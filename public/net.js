// Tiny auto-reconnecting websocket client.
export function connect(role, onMsg, onStatus = () => {}) {
  let ws;
  function go() {
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    ws = new WebSocket(`${proto}://${location.host}/ws`);
    ws.onopen = () => { ws.send(JSON.stringify({ t: 'hello', role })); onStatus(true); };
    ws.onmessage = (e) => { try { onMsg(JSON.parse(e.data)); } catch (err) { console.error(err); } };
    ws.onclose = () => { onStatus(false); setTimeout(go, 1000); };
    ws.onerror = () => ws.close();
  }
  go();
  return {
    send(o) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(o)); },
    get buffered() { return ws ? ws.bufferedAmount : 0; },
  };
}
