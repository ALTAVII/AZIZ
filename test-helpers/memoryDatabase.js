// Remplace la base MySQL dans les tests : mêmes méthodes, mais tout reste en mémoire.
class MemoryDatabase {
  constructor() {
    this.rows = new Map();
  }

  #get(key) {
    return this.rows.has(key) ? JSON.parse(this.rows.get(key)) : null;
  }

  async getGuild(kind, guildId) {
    return this.#get(`guild/${kind}/${guildId}`);
  }

  async setGuild(kind, guildId, data) {
    this.rows.set(`guild/${kind}/${guildId}`, JSON.stringify(data));
  }

  async getSetting(name) {
    return this.#get(`setting/${name}`);
  }

  async setSetting(name, value) {
    this.rows.set(`setting/${name}`, JSON.stringify(value));
  }

  async transaction(run) {
    const before = new Map(this.rows);
    try {
      return await run(this);
    } catch (err) {
      this.rows = before;
      throw err;
    }
  }

  async updateGuild(kind, guildId, change) {
    const next = change(await this.getGuild(kind, guildId));
    await this.setGuild(kind, guildId, next);
    return next;
  }

  async close() {}
}

module.exports = { MemoryDatabase };
