// Package acp implements the client side of the Agent Client Protocol
// (https://agentclientprotocol.com): newline-delimited JSON-RPC 2.0 over the
// agent process' stdio.
package acp

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"strconv"
	"sync"
	"sync/atomic"
)

// RPCError is a JSON-RPC error object.
type RPCError struct {
	Code    int             `json:"code"`
	Message string          `json:"message"`
	Data    json.RawMessage `json:"data,omitempty"`
}

func (e *RPCError) Error() string {
	if len(e.Data) > 0 {
		return fmt.Sprintf("%s (%d): %s", e.Message, e.Code, string(e.Data))
	}
	return fmt.Sprintf("%s (%d)", e.Message, e.Code)
}

// Common error codes.
const (
	CodeMethodNotFound = -32601
	CodeInternal       = -32603
	CodeAuthRequired   = -32000
)

type inbound struct {
	ID     json.RawMessage `json:"id,omitempty"`
	Method string          `json:"method,omitempty"`
	Params json.RawMessage `json:"params,omitempty"`
	Result json.RawMessage `json:"result,omitempty"`
	Error  *RPCError       `json:"error,omitempty"`
}

type response struct {
	JSONRPC string          `json:"jsonrpc"`
	ID      json.RawMessage `json:"id"`
	Result  any             `json:"result"`
}

type errResponse struct {
	JSONRPC string          `json:"jsonrpc"`
	ID      json.RawMessage `json:"id"`
	Error   *RPCError       `json:"error"`
}

type request struct {
	JSONRPC string `json:"jsonrpc"`
	ID      int64  `json:"id"`
	Method  string `json:"method"`
	Params  any    `json:"params"`
}

type notification struct {
	JSONRPC string `json:"jsonrpc"`
	Method  string `json:"method"`
	Params  any    `json:"params"`
}

// Handler answers requests and notifications initiated by the agent.
type Handler interface {
	HandleRequest(ctx context.Context, method string, params json.RawMessage) (any, error)
	HandleNotification(method string, params json.RawMessage)
}

type result struct {
	raw json.RawMessage
	err error
}

// Conn is a bidirectional JSON-RPC connection.
type Conn struct {
	w       io.Writer
	wmu     sync.Mutex
	nextID  atomic.Int64
	pmu     sync.Mutex
	pending map[int64]chan result
	handler Handler
	ctx     context.Context
	cancel  context.CancelFunc
	done    chan struct{}
	err     error
}

// NewConn starts reading from r immediately.
func NewConn(r io.Reader, w io.Writer, h Handler) *Conn {
	ctx, cancel := context.WithCancel(context.Background())
	c := &Conn{w: w, pending: map[int64]chan result{}, handler: h, ctx: ctx, cancel: cancel, done: make(chan struct{})}
	go c.readLoop(r)
	return c
}

// Done is closed when the read side ends.
func (c *Conn) Done() <-chan struct{} { return c.done }

// Err returns the reason the connection closed.
func (c *Conn) Err() error { return c.err }

func (c *Conn) readLoop(r io.Reader) {
	sc := bufio.NewScanner(r)
	sc.Buffer(make([]byte, 0, 1<<16), 64<<20)
	for sc.Scan() {
		line := sc.Bytes()
		if len(line) == 0 {
			continue
		}
		var msg inbound
		if err := json.Unmarshal(line, &msg); err != nil {
			continue // ignore non-protocol output
		}
		switch {
		case msg.Method != "" && len(msg.ID) > 0:
			m := msg
			go c.serve(m)
		case msg.Method != "":
			// Notifications are handled in order so streamed chunks stay ordered.
			c.handler.HandleNotification(msg.Method, msg.Params)
		case len(msg.ID) > 0:
			id, err := strconv.ParseInt(string(msg.ID), 10, 64)
			if err != nil {
				continue
			}
			c.pmu.Lock()
			ch := c.pending[id]
			delete(c.pending, id)
			c.pmu.Unlock()
			if ch != nil {
				if msg.Error != nil {
					ch <- result{err: msg.Error}
				} else {
					ch <- result{raw: msg.Result}
				}
			}
		}
	}
	c.err = sc.Err()
	if c.err == nil {
		c.err = io.EOF
	}
	c.cancel()
	c.pmu.Lock()
	for id, ch := range c.pending {
		ch <- result{err: errors.New("agent connection closed")}
		delete(c.pending, id)
	}
	c.pmu.Unlock()
	close(c.done)
}

func (c *Conn) serve(m inbound) {
	res, err := c.handler.HandleRequest(c.ctx, m.Method, m.Params)
	if err != nil {
		var re *RPCError
		if !errors.As(err, &re) {
			re = &RPCError{Code: CodeInternal, Message: err.Error()}
		}
		_ = c.write(errResponse{JSONRPC: "2.0", ID: m.ID, Error: re})
		return
	}
	_ = c.write(response{JSONRPC: "2.0", ID: m.ID, Result: res})
}

func (c *Conn) write(v any) error {
	b, err := json.Marshal(v)
	if err != nil {
		return err
	}
	b = append(b, '\n')
	c.wmu.Lock()
	defer c.wmu.Unlock()
	_, err = c.w.Write(b)
	return err
}

// Call sends a request and decodes the result into out (may be nil).
func (c *Conn) Call(ctx context.Context, method string, params, out any) error {
	id := c.nextID.Add(1)
	ch := make(chan result, 1)
	c.pmu.Lock()
	c.pending[id] = ch
	c.pmu.Unlock()
	if err := c.write(request{JSONRPC: "2.0", ID: id, Method: method, Params: params}); err != nil {
		c.pmu.Lock()
		delete(c.pending, id)
		c.pmu.Unlock()
		return err
	}
	select {
	case r := <-ch:
		if r.err != nil {
			return r.err
		}
		if out != nil && len(r.raw) > 0 {
			return json.Unmarshal(r.raw, out)
		}
		return nil
	case <-ctx.Done():
		c.pmu.Lock()
		delete(c.pending, id)
		c.pmu.Unlock()
		return ctx.Err()
	case <-c.done:
		return errors.New("agent connection closed")
	}
}

// Notify sends a notification.
func (c *Conn) Notify(method string, params any) error {
	return c.write(notification{JSONRPC: "2.0", Method: method, Params: params})
}
