/** Keeps the latest requests in memory. The oldest ones are dropped first. */
export class Store {
  #items = [];
  #nextId = 1;

  constructor(limit = 200) {
    this.limit = limit;
  }

  add(request) {
    const item = { id: this.#nextId++, receivedAt: new Date().toISOString(), replays: [], ...request };
    this.#items.unshift(item);
    this.#items.length = Math.min(this.#items.length, this.limit);
    return item;
  }

  find(id) {
    return this.#items.find((item) => item.id === id);
  }

  search(text = '') {
    const wanted = text.toLowerCase();
    return this.#items.filter((item) =>
      `${item.method} ${item.path} ${item.body.toString('utf8')}`.toLowerCase().includes(wanted));
  }

  clear() {
    this.#items = [];
  }
}
