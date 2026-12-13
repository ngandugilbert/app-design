package mcpview

import (
	"bufio"
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"sync"
	"time"
)

// RunBridge is a stdio MCP server that forwards every JSON-RPC line from in to
// the App Design HTTP endpoint and writes replies to out. Agents that only
// support stdio MCP servers launch the app binary with `--mcp-bridge`.
func RunBridge(url, token string, in io.Reader, out io.Writer) error {
	client := &http.Client{Timeout: 90 * time.Second}
	var wmu sync.Mutex
	var wg sync.WaitGroup
	write := func(b []byte) {
		wmu.Lock()
		defer wmu.Unlock()
		_, _ = out.Write(append(bytes.TrimSpace(b), '\n'))
	}
	sc := bufio.NewScanner(in)
	sc.Buffer(make([]byte, 0, 1<<16), 16<<20)
	for sc.Scan() {
		line := append([]byte(nil), bytes.TrimSpace(sc.Bytes())...)
		if len(line) == 0 {
			continue
		}
		wg.Add(1)
		// requests run concurrently so a slow render doesn't block pings
		go func() {
			defer wg.Done()
			req, err := http.NewRequest(http.MethodPost, url, bytes.NewReader(line))
			if err != nil {
				return
			}
			req.Header.Set("Content-Type", "application/json")
			req.Header.Set("Accept", "application/json, text/event-stream")
			req.Header.Set("Authorization", "Bearer "+token)
			resp, err := client.Do(req)
			if err != nil {
				write(errorFor(line, "App Design is not reachable. Open App Design and turn on Settings > Outside agents (MCP). ("+err.Error()+")"))
				return
			}
			defer resp.Body.Close()
			body, _ := io.ReadAll(resp.Body)
			if resp.StatusCode == http.StatusAccepted || len(bytes.TrimSpace(body)) == 0 {
				return
			}
			if resp.StatusCode != http.StatusOK {
				write(errorFor(line, "App Design returned "+resp.Status))
				return
			}
			write(body)
		}()
	}
	wg.Wait()
	return sc.Err()
}

// errorFor builds a JSON-RPC error reply for a request line (if it has an id).
func errorFor(line []byte, msg string) []byte {
	var m rpcMsg
	if json.Unmarshal(line, &m) != nil || len(m.ID) == 0 {
		return nil
	}
	return reply(m.ID, nil, &rpcErr{-32603, msg})
}
