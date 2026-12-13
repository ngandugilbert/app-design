package cloud

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"net/url"
	"os"
	"path"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode/utf8"
)

const (
	metaDir     = ".appdesign"
	linkFile    = "cloud.json"
	maxFileSize = 10 << 20
)

// Link ties a folder to its cloud project. It lives in .appdesign/cloud.json.
type Link struct {
	ProjectID string `json:"projectId"`
	UserID    string `json:"userId"`
	Name      string `json:"name"`
	// Created is false until the cloud row exists (the upload was requested
	// while offline).
	Created bool `json:"created"`
	// Base holds each file's hash as of the last sync: the common ancestor
	// that tells which side changed.
	Base     map[string]string `json:"base"`
	SyncedAt int64             `json:"syncedAt"` // unix ms
	// RemoteAt is the cloud project's updated_at as of the last sync that
	// left both sides equal. While it still matches and no local file
	// changed, a sync needs only one tiny request.
	RemoteAt string `json:"remoteAt,omitempty"`
}

// Result describes what one sync did.
type Result struct {
	Pulled    []string `json:"pulled"`
	Pushed    []string `json:"pushed"`
	Conflicts []string `json:"conflicts"` // local kept; cloud copy saved under .appdesign/conflicts
	Skipped   []string `json:"skipped"`   // too large to upload
	// Unlinked means the cloud project was deleted; local files are untouched.
	Unlinked bool `json:"unlinked"`
}

// ErrOtherAccount means the folder is linked to a different user.
var ErrOtherAccount = errors.New("this folder is saved to a different account")

// ReadLink returns the folder's link, or nil if it was never uploaded.
func ReadLink(dir string) *Link {
	b, err := os.ReadFile(filepath.Join(dir, metaDir, linkFile))
	if err != nil {
		return nil
	}
	var l Link
	if json.Unmarshal(b, &l) != nil || l.ProjectID == "" {
		return nil
	}
	if l.Base == nil {
		l.Base = map[string]string{}
	}
	return &l
}

func writeLink(dir string, l *Link) error {
	if err := os.MkdirAll(filepath.Join(dir, metaDir), 0o755); err != nil {
		return err
	}
	b, err := json.MarshalIndent(l, "", "  ")
	if err != nil {
		return err
	}
	return writeAtomic(filepath.Join(dir, metaDir, linkFile), b, 0o644)
}

// Unlink forgets the folder's cloud project.
func Unlink(dir string) error {
	err := os.Remove(filepath.Join(dir, metaDir, linkFile))
	if errors.Is(err, os.ErrNotExist) {
		return nil
	}
	return err
}

func newID() string {
	var b [16]byte
	_, _ = rand.Read(b[:])
	b[6] = b[6]&0x0f | 0x40
	b[8] = b[8]&0x3f | 0x80
	h := hex.EncodeToString(b[:])
	return h[:8] + "-" + h[8:12] + "-" + h[12:16] + "-" + h[16:20] + "-" + h[20:]
}

// Attach marks a folder for upload. It works offline; the next Sync uploads.
func (c *Client) Attach(dir string) error {
	s := c.Current()
	if s == nil {
		return ErrSignedOut
	}
	if l := ReadLink(dir); l != nil {
		if l.UserID != s.UserID {
			return ErrOtherAccount
		}
		return nil
	}
	return writeLink(dir, &Link{ProjectID: newID(), UserID: s.UserID, Name: filepath.Base(dir), Base: map[string]string{}})
}

// Project is a cloud project.
type Project struct {
	ID        string    `json:"id"`
	Name      string    `json:"name"`
	UpdatedAt time.Time `json:"updated_at"`
}

// Projects lists the user's cloud projects, newest first.
func (c *Client) Projects(ctx context.Context) ([]Project, error) {
	var out []Project
	err := c.rest(ctx, "GET", "projects", url.Values{"select": {"id,name,updated_at"}, "order": {"updated_at.desc"}}, nil, "", &out)
	return out, err
}

// DesignFiles returns the .ui files of the given projects, for thumbnails.
func (c *Client) DesignFiles(ctx context.Context, ids []string) (map[string]map[string]string, error) {
	out := map[string]map[string]string{}
	if len(ids) == 0 {
		return out, nil
	}
	var rows []struct {
		ProjectID string `json:"project_id"`
		Path      string `json:"path"`
		Content   string `json:"content"`
	}
	q := url.Values{
		"project_id": {"in.(" + strings.Join(ids, ",") + ")"},
		"select":     {"project_id,path,content"}, "path": {"like.*.ui"}, "deleted": {"is.false"},
		"encoding": {"eq.utf8"}, "order": {"updated_at.desc"}, "limit": {"200"},
	}
	if err := c.rest(ctx, "GET", "project_files", q, nil, "", &rows); err != nil {
		return nil, err
	}
	for _, r := range rows {
		if out[r.ProjectID] == nil {
			out[r.ProjectID] = map[string]string{}
		}
		out[r.ProjectID][r.Path] = r.Content
	}
	return out, nil
}

// DeleteProject removes the cloud copy (files cascade).
func (c *Client) DeleteProject(ctx context.Context, id string) error {
	return c.rest(ctx, "DELETE", "projects", url.Values{"id": {"eq." + id}}, nil, "", nil)
}

// Download fills an empty folder with a cloud project and links it.
func (c *Client) Download(ctx context.Context, p Project, dir string) error {
	s := c.Current()
	if s == nil {
		return ErrSignedOut
	}
	if err := writeLink(dir, &Link{ProjectID: p.ID, UserID: s.UserID, Name: p.Name, Created: true, Base: map[string]string{}}); err != nil {
		return err
	}
	res, err := c.Sync(ctx, dir)
	if err == nil && res.Unlinked {
		err = errors.New("that project no longer exists")
	}
	return err
}

// Syncable reports whether a slash-separated, project-relative path belongs in
// the cloud. It also guards pulls: nothing else is ever written from the cloud.
func Syncable(p string) bool {
	if p == "" || p != path.Clean(p) || path.IsAbs(p) || p == ".." || strings.HasPrefix(p, "../") || strings.ContainsAny(p, "\\:*?\"<>|\x00") {
		return false
	}
	parts := strings.Split(p, "/")
	for _, s := range parts {
		// Windows ignores trailing dots and spaces, which would alias names.
		if strings.TrimRight(s, ". ") != s {
			return false
		}
	}
	switch {
	case parts[0] == metaDir:
		switch rest := strings.Join(parts[1:], "/"); rest {
		case "comments.json", "chat.json", "style.json", "layout.json", "skills.json":
			return true
		default:
			return len(parts) == 3 && parts[1] == "skills" && strings.HasSuffix(p, ".md")
		}
	case parts[0] == "references":
		return len(parts) > 1
	}
	if len(parts) > 4 || !strings.EqualFold(path.Ext(p), ".ui") {
		return false
	}
	for _, d := range parts[:len(parts)-1] {
		if strings.HasPrefix(d, ".") || d == "node_modules" {
			return false
		}
	}
	return true
}

func hash(b []byte) string {
	h := sha256.Sum256(b)
	return hex.EncodeToString(h[:])
}

// hashes remembers each file's hash by size and modification time, so a
// periodic sync of an unchanged folder reads no file contents.
var hashes sync.Map // absolute path -> cachedHash

type cachedHash struct {
	size int64
	mod  time.Time
	sum  string
}

func hashFile(p string, info fs.FileInfo) (string, error) {
	if c, ok := hashes.Load(p); ok {
		if c := c.(cachedHash); c.size == info.Size() && c.mod.Equal(info.ModTime()) {
			return c.sum, nil
		}
	}
	b, err := os.ReadFile(p)
	if err != nil {
		return "", err
	}
	sum := hash(b)
	// Only trust the cache if the file didn't change while it was read.
	if int64(len(b)) == info.Size() {
		hashes.Store(p, cachedHash{info.Size(), info.ModTime(), sum})
	}
	return sum, nil
}

// scan hashes the folder's syncable files. Files that are too large or can't
// be read are returned in skip: they must not look deleted.
func scan(dir string) (files map[string]string, skip map[string]bool, err error) {
	files, skip = map[string]string{}, map[string]bool{}
	err = filepath.WalkDir(dir, func(p string, d fs.DirEntry, err error) error {
		if err != nil {
			return err // a partial listing would read as deletions
		}
		rel, _ := filepath.Rel(dir, p)
		rel = filepath.ToSlash(rel)
		if d.IsDir() {
			if p != dir && (d.Name() == "node_modules" || (strings.HasPrefix(d.Name(), ".") && rel != metaDir)) {
				return filepath.SkipDir
			}
			return nil
		}
		if !d.Type().IsRegular() || !Syncable(rel) {
			return nil
		}
		info, err := d.Info()
		if err != nil || info.Size() > maxFileSize {
			skip[rel] = true
			return nil
		}
		sum, err := hashFile(p, info)
		if err != nil {
			skip[rel] = true
			return nil
		}
		files[rel] = sum
		return nil
	})
	return files, skip, err
}

type remoteFile struct {
	Path     string `json:"path"`
	Content  string `json:"content"`
	Encoding string `json:"encoding"`
	SHA      string `json:"sha256"`
	Deleted  bool   `json:"deleted"`
}

func (c *Client) manifest(ctx context.Context, id string) (map[string]remoteFile, error) {
	const page = 500
	out := map[string]remoteFile{}
	for off := 0; ; off += page {
		var rows []remoteFile
		q := url.Values{
			"project_id": {"eq." + id}, "select": {"path,sha256,deleted"}, "order": {"path"},
			"limit": {strconv.Itoa(page)}, "offset": {strconv.Itoa(off)},
		}
		if err := c.rest(ctx, "GET", "project_files", q, nil, "", &rows); err != nil {
			return nil, err
		}
		for _, r := range rows {
			out[r.Path] = r
		}
		if len(rows) < page {
			return out, nil
		}
	}
}

func fileQuery(id, p string) url.Values {
	return url.Values{"project_id": {"eq." + id}, "path": {"eq." + p}}
}

// fetch downloads one file and checks it against its hash.
func (c *Client) fetch(ctx context.Context, id, p string) ([]byte, string, error) {
	q := fileQuery(id, p)
	q.Set("select", "content,encoding,sha256")
	var rows []remoteFile
	if err := c.rest(ctx, "GET", "project_files", q, nil, "", &rows); err != nil {
		return nil, "", err
	}
	if len(rows) == 0 {
		return nil, "", fmt.Errorf("%s disappeared from the cloud during sync", p)
	}
	b := []byte(rows[0].Content)
	if rows[0].Encoding == "base64" {
		var err error
		if b, err = base64.StdEncoding.DecodeString(rows[0].Content); err != nil {
			return nil, "", err
		}
	}
	if hash(b) != rows[0].SHA {
		return nil, "", fmt.Errorf("%s is damaged in the cloud", p)
	}
	return b, rows[0].SHA, nil
}

// push writes one file (b == nil deletes it), only if the cloud still holds
// what we last saw. It returns false when another device got there first.
func (c *Client) push(ctx context.Context, id, p string, b []byte, seen *remoteFile) (bool, error) {
	row := map[string]any{"content": "", "encoding": "utf8", "sha256": "", "deleted": b == nil}
	if b != nil {
		row["sha256"] = hash(b)
		// Postgres text can't hold NUL.
		if utf8.Valid(b) && !strings.ContainsRune(string(b), 0) {
			row["content"] = string(b)
		} else {
			row["content"], row["encoding"] = base64.StdEncoding.EncodeToString(b), "base64"
		}
	}
	var out []struct {
		Path string `json:"path"`
	}
	if seen == nil {
		row["project_id"], row["path"] = id, p
		err := c.rest(ctx, "POST", "project_files", url.Values{"select": {"path"}}, row, "return=representation", &out)
		var ae *APIError
		if errors.As(err, &ae) && ae.Status == 409 {
			return false, nil
		}
		return err == nil, err
	}
	q := fileQuery(id, p)
	q.Set("sha256", "eq."+seen.SHA)
	q.Set("select", "path")
	err := c.rest(ctx, "PATCH", "project_files", q, row, "return=representation", &out)
	return err == nil && len(out) > 0, err
}

// ensureProject creates the cloud row if needed, and reports whether it was
// deleted elsewhere. stamp is the project's updated_at, which every file
// write bumps; "" when unknown.
func (c *Client) ensureProject(ctx context.Context, l *Link) (stamp string, gone bool, err error) {
	if !l.Created {
		err := c.rest(ctx, "POST", "projects", url.Values{"on_conflict": {"id"}},
			map[string]any{"id": l.ProjectID, "name": l.Name}, "resolution=ignore-duplicates", nil)
		if err != nil {
			return "", false, err
		}
		l.Created = true
		return "", false, nil
	}
	var rows []struct {
		UpdatedAt string `json:"updated_at"`
	}
	err = c.rest(ctx, "GET", "projects", url.Values{"id": {"eq." + l.ProjectID}, "select": {"id,updated_at"}}, nil, "", &rows)
	if err != nil || len(rows) == 0 {
		return "", err == nil, err
	}
	return rows[0].UpdatedAt, false, nil
}

// settled reports whether the local files are exactly what the last sync left.
func settled(l *Link, local map[string]string) bool {
	n := 0
	for p, h := range l.Base {
		if !Syncable(p) {
			continue
		}
		if local[p] != h {
			return false
		}
		n++
	}
	return n == len(local)
}

// unchanged reports whether the file still has the hash seen by scan, so a
// pull never overwrites an edit made while the sync was running.
func unchanged(file, want string) bool {
	b, err := os.ReadFile(file)
	if errors.Is(err, os.ErrNotExist) {
		return want == ""
	}
	return err == nil && hash(b) == want
}

// Sync brings a linked folder and its cloud project together. For each file it
// compares both sides with the last synced version: one side changed → copy it
// over; both changed → keep the local file and save the cloud one aside.
// Not safe to run concurrently on the same folder.
func (c *Client) Sync(ctx context.Context, dir string) (res Result, err error) {
	l := ReadLink(dir)
	if l == nil {
		return res, errors.New("this project is not saved to the cloud")
	}
	s := c.Current()
	if s == nil {
		return res, ErrSignedOut
	}
	if s.UserID != l.UserID {
		return res, ErrOtherAccount
	}
	before, _ := json.Marshal(l)
	stamp, gone, err := c.ensureProject(ctx, l)
	if err != nil {
		return res, err
	}
	if gone {
		res.Unlinked = true
		return res, Unlink(dir)
	}
	local, skip, err := scan(dir)
	if err != nil {
		return res, err
	}
	for p := range skip {
		res.Skipped = append(res.Skipped, p)
	}
	// Nothing changed on either side: done, without touching the disk.
	if stamp != "" && stamp == l.RemoteAt && l.SyncedAt > 0 && settled(l, local) {
		return res, nil
	}
	// Keep the progress made so far, even if a later file fails. The link
	// is only rewritten when it changed.
	defer func() {
		// Our own pushes bump updated_at: the next sync confirms the new stamp.
		if err == nil && len(res.Pushed) == 0 && len(res.Conflicts) == 0 && settled(l, local) {
			l.RemoteAt = stamp
		} else {
			l.RemoteAt = ""
		}
		if after, _ := json.Marshal(l); err == nil && (l.SyncedAt == 0 || string(after) != string(before)) {
			l.SyncedAt = time.Now().UnixMilli()
		}
		if after, _ := json.Marshal(l); string(after) != string(before) {
			if werr := writeLink(dir, l); err == nil {
				err = werr
			}
		}
	}()

	remote, err := c.manifest(ctx, l.ProjectID)
	if err != nil {
		return res, err
	}
	paths := map[string]bool{}
	for p := range local {
		paths[p] = true
	}
	for p := range remote {
		paths[p] = Syncable(p)
	}
	for p := range l.Base {
		paths[p] = Syncable(p)
	}
	when := time.Now().Format("20060102-150405")

	for p, ok := range paths {
		if !ok {
			continue
		}
		if skip[p] {
			continue // already in res.Skipped; must not look deleted
		}
		file := filepath.Join(dir, filepath.FromSlash(p))
		here, base := local[p], l.Base[p]
		var seen *remoteFile
		there := ""
		if r, found := remote[p]; found {
			seen, there = &r, r.SHA
		} else {
			// Rows are only ever tombstoned, so a missing one is not a
			// deletion: never remove a local file because of it.
			base = ""
		}
		setBase := func(h string) {
			if h == "" {
				delete(l.Base, p)
			} else {
				l.Base[p] = h
			}
		}

		pull := here == base
		if here == there {
			setBase(here)
			continue
		}
		if here != base && there != base { // both changed
			switch {
			case here == "":
				pull = true // edited elsewhere after we deleted it: restore
			case there != "":
				b, _, err := c.fetch(ctx, l.ProjectID, p)
				if err != nil {
					return res, err
				}
				aside := filepath.Join(dir, metaDir, "conflicts", when, filepath.FromSlash(p))
				if err := os.MkdirAll(filepath.Dir(aside), 0o755); err != nil {
					return res, err
				}
				if err := os.WriteFile(aside, b, 0o644); err != nil {
					return res, err
				}
				res.Conflicts = append(res.Conflicts, p)
			}
		}

		if pull {
			if there == "" {
				if !unchanged(file, here) {
					continue
				}
				if err := os.Remove(file); err != nil && !errors.Is(err, os.ErrNotExist) {
					return res, err
				}
				setBase("")
			} else {
				b, sha, err := c.fetch(ctx, l.ProjectID, p)
				if err != nil {
					return res, err
				}
				if err := os.MkdirAll(filepath.Dir(file), 0o755); err != nil {
					return res, err
				}
				if !unchanged(file, here) {
					continue
				}
				if err := writeAtomic(file, b, 0o644); err != nil {
					return res, err
				}
				setBase(sha)
			}
			res.Pulled = append(res.Pulled, p)
			continue
		}

		var b []byte
		if here != "" {
			if b, err = os.ReadFile(file); err != nil {
				continue // changing under us; next sync
			}
			if b == nil {
				b = []byte{}
			}
		}
		done, err := c.push(ctx, l.ProjectID, p, b, seen)
		if err != nil {
			return res, err
		}
		if !done {
			continue
		}
		if b == nil {
			setBase("")
		} else {
			setBase(hash(b))
		}
		res.Pushed = append(res.Pushed, p)
	}
	return res, nil
}
