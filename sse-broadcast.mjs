// turn_update carries a complete text/blocks snapshot; intermediate snapshots
// can be replaced while a client is waiting for its writable stream to drain.
export function createSseBroadcaster(clients) {
  const states = new WeakMap();
  function remove(client, state) {
    clients.delete(client);
    state.pending.clear();
    state.snapshots.clear();
    client.removeListener('drain', state.flush);
    client.removeListener('close', state.close);
    states.delete(client);
  }
  function stateFor(client) {
    let state = states.get(client);
    if (state) return state;
    state = { blocked: false, pending: new Map(), snapshots: new Map(), next: 0 };
    state.close = () => remove(client, state);
    state.flush = () => {
      state.blocked = false;
      for (const [id, event] of state.pending) {
        state.pending.delete(id);
        if (event.type === 'turn_update') state.snapshots.delete(event.chatId);
        if (client.destroyed || client.writableEnded) return remove(client, state);
        try {
          if (!client.write('data: ' + JSON.stringify(event) + '\n\n')) {
            state.blocked = true;
            client.once('drain', state.flush);
            return;
          }
        } catch { return remove(client, state); }
      }
    };
    client.once('close', state.close);
    states.set(client, state);
    return state;
  }
  return function broadcast(event) {
    let line;
    for (const client of clients) {
      const state = stateFor(client);
      if (client.destroyed || client.writableEnded) {
        remove(client, state);
        continue;
      }
      if (state.blocked) {
        let queued = event;
        if (event.type === 'turn_update' && event.chatId) {
          const previousId = state.snapshots.get(event.chatId);
          if (previousId !== undefined) {
            queued = { ...state.pending.get(previousId), ...event };
            state.pending.delete(previousId);
          }
          state.snapshots.set(event.chatId, state.next);
        }
        state.pending.set(state.next++, queued);
        continue;
      }
      try {
        line ??= 'data: ' + JSON.stringify(event) + '\n\n';
        if (!client.write(line)) {
          state.blocked = true;
          client.once('drain', state.flush);
        }
      } catch { remove(client, state); }
    }
  };
}
