// Package cloud signs users in with Supabase and keeps local project folders in
// step with their cloud copies. The folder on disk is always the working copy;
// everything here tolerates being offline and tries again later.
package cloud

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

// Session is a signed-in user. It is stored encrypted on disk.
type Session struct {
	AccessToken  string    `json:"accessToken"`
	RefreshToken string    `json:"refreshToken"`
	ExpiresAt    time.Time `json:"expiresAt"`
	UserID       string    `json:"userId"`
	Email        string    `json:"email"`
}

// APIError is a request the server understood and rejected.
type APIError struct {
	Status int
	Msg    string
}

func (e *APIError) Error() string { return e.Msg }

// ErrSignedOut means there is no usable session.
var ErrSignedOut = errors.New("not signed in")

// IsOffline reports whether err is worth retrying later: the server could not
// be reached, or is having trouble.
func IsOffline(err error) bool {
	var ue *url.Error
	if errors.As(err, &ue) {
		return true
	}
	var ae *APIError
	return errors.As(err, &ae) && (ae.Status >= 500 || ae.Status == http.StatusTooManyRequests)
}

// Client talks to one Supabase project.
type Client struct {
	URL, Key string
	HTTP     *http.Client

	path    string // session file; "" keeps the session in memory only
	mu      sync.Mutex
	session *Session
}

// NewClient loads any saved session from sessionPath.
func NewClient(baseURL, key, sessionPath string) *Client {
	c := &Client{URL: strings.TrimRight(baseURL, "/"), Key: key, path: sessionPath, HTTP: &http.Client{Timeout: 60 * time.Second}}
	c.session = c.load()
	return c
}

func (c *Client) load() *Session {
	if c.path == "" {
		return nil
	}
	b, err := os.ReadFile(c.path)
	if err != nil {
		return nil
	}
	if b, err = unprotect(b); err != nil {
		return nil
	}
	var s Session
	if json.Unmarshal(b, &s) != nil || s.RefreshToken == "" {
		return nil
	}
	return &s
}

// setSession must be called with c.mu held.
func (c *Client) setSession(s *Session) error {
	c.session = s
	if c.path == "" {
		return nil
	}
	if s == nil {
		err := os.Remove(c.path)
		if errors.Is(err, os.ErrNotExist) {
			return nil
		}
		return err
	}
	b, err := json.Marshal(s)
	if err != nil {
		return err
	}
	if b, err = protect(b); err != nil {
		return err
	}
	if err := os.MkdirAll(filepath.Dir(c.path), 0o700); err != nil {
		return err
	}
	return writeAtomic(c.path, b, 0o600)
}

// Current returns a copy of the session, or nil when signed out. No network.
func (c *Client) Current() *Session {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.session == nil {
		return nil
	}
	s := *c.session
	return &s
}

type tokenReply struct {
	AccessToken  string `json:"access_token"`
	RefreshToken string `json:"refresh_token"`
	ExpiresIn    int    `json:"expires_in"`
	User         struct {
		ID    string `json:"id"`
		Email string `json:"email"`
	} `json:"user"`
}

func (t tokenReply) session() *Session {
	return &Session{
		AccessToken: t.AccessToken, RefreshToken: t.RefreshToken,
		ExpiresAt: time.Now().Add(time.Duration(t.ExpiresIn) * time.Second),
		UserID:    t.User.ID, Email: t.User.Email,
	}
}

// SignIn exchanges an email and password for a session.
func (c *Client) SignIn(ctx context.Context, email, password string) error {
	var t tokenReply
	err := c.send(ctx, "POST", "/auth/v1/token", url.Values{"grant_type": {"password"}},
		map[string]string{"email": email, "password": password}, "", "", &t)
	if err != nil {
		return err
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.setSession(t.session())
}

// SignUp creates an account. signedIn is false when the project requires the
// user to confirm their email before signing in.
func (c *Client) SignUp(ctx context.Context, email, password string) (signedIn bool, err error) {
	var t tokenReply
	if err := c.send(ctx, "POST", "/auth/v1/signup", nil,
		map[string]string{"email": email, "password": password}, "", "", &t); err != nil {
		return false, err
	}
	if t.AccessToken == "" {
		return false, nil
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	return true, c.setSession(t.session())
}

// SignOut forgets the session, revoking it on the server when reachable.
func (c *Client) SignOut(ctx context.Context) error {
	s := c.Current()
	if s != nil {
		_ = c.send(ctx, "POST", "/auth/v1/logout", url.Values{"scope": {"local"}}, nil, s.AccessToken, "", nil)
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.setSession(nil)
}

// token returns a fresh access token, refreshing it when it is about to expire.
func (c *Client) token(ctx context.Context) (string, error) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.session == nil {
		return "", ErrSignedOut
	}
	if time.Until(c.session.ExpiresAt) > time.Minute {
		return c.session.AccessToken, nil
	}
	var t tokenReply
	err := c.send(ctx, "POST", "/auth/v1/token", url.Values{"grant_type": {"refresh_token"}},
		map[string]string{"refresh_token": c.session.RefreshToken}, "", "", &t)
	if err != nil {
		if IsOffline(err) {
			return "", err // keep the session; try again later
		}
		// Another running copy of the app may have rotated the token already.
		if s := c.load(); s != nil && s.RefreshToken != c.session.RefreshToken {
			c.session = s
			return s.AccessToken, nil
		}
		_ = c.setSession(nil)
		return "", ErrSignedOut
	}
	if err := c.setSession(t.session()); err != nil {
		return "", err
	}
	return c.session.AccessToken, nil
}

// rest calls PostgREST as the signed-in user.
func (c *Client) rest(ctx context.Context, method, table string, q url.Values, body any, prefer string, out any) error {
	tok, err := c.token(ctx)
	if err != nil {
		return err
	}
	return c.send(ctx, method, "/rest/v1/"+table, q, body, tok, prefer, out)
}

func (c *Client) send(ctx context.Context, method, path string, q url.Values, body any, token, prefer string, out any) error {
	var r io.Reader
	if body != nil {
		b, err := json.Marshal(body)
		if err != nil {
			return err
		}
		r = bytes.NewReader(b)
	}
	u := c.URL + path
	if len(q) > 0 {
		u += "?" + q.Encode()
	}
	req, err := http.NewRequestWithContext(ctx, method, u, r)
	if err != nil {
		return err
	}
	req.Header.Set("apikey", c.Key)
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	if prefer != "" {
		req.Header.Set("Prefer", prefer)
	}
	res, err := c.HTTP.Do(req)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	b, err := io.ReadAll(res.Body)
	if err != nil {
		return &url.Error{Op: method, URL: u, Err: err}
	}
	if res.StatusCode >= 300 {
		var e struct {
			Msg     string `json:"msg"`
			Message string `json:"message"`
			Desc    string `json:"error_description"`
		}
		_ = json.Unmarshal(b, &e)
		msg := e.Msg
		for _, m := range []string{e.Desc, e.Message, fmt.Sprintf("request failed (%s)", res.Status)} {
			if msg == "" {
				msg = m
			}
		}
		return &APIError{Status: res.StatusCode, Msg: msg}
	}
	if out == nil || len(b) == 0 {
		return nil
	}
	return json.Unmarshal(b, out)
}

func writeAtomic(path string, b []byte, mode os.FileMode) error {
	f, err := os.CreateTemp(filepath.Dir(path), ".tmp-*")
	if err != nil {
		return err
	}
	defer os.Remove(f.Name())
	_, err = f.Write(b)
	if cerr := f.Close(); err == nil {
		err = cerr
	}
	if err != nil {
		return err
	}
	_ = os.Chmod(f.Name(), mode)
	return os.Rename(f.Name(), path)
}
