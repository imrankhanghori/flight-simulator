const SETTINGS_KEY = "fs_settings_v2";
const STATE_KEY = "fs_saved_state_v2";
const HISTORY_KEY = "fs_history_v2";

export class SaveManager {
  loadSettings() {
    try {
      const raw = localStorage.getItem(SETTINGS_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  }

  saveSettings(settings) {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch {
      return false;
    }
    return true;
  }

  async saveFlightState(snapshot) {
    try {
      localStorage.setItem(STATE_KEY, JSON.stringify(snapshot));
    } catch {}
    try {
      await fetch("/api/state", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ data: snapshot }),
      });
      return true;
    } catch {
      return false;
    }
  }

  async loadFlightState() {
    try {
      const res = await fetch("/api/state");
      if (res.ok) {
        const json = await res.json();
        if (json.saved && json.data) return json.data;
      }
    } catch {}
    try {
      const raw = localStorage.getItem(STATE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  async loadHistory() {
    try {
      const res = await fetch("/api/history");
      if (res.ok) {
        const json = await res.json();
        if (Array.isArray(json.history)) return json.history;
      }
    } catch {}
    try {
      const raw = localStorage.getItem(HISTORY_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  async recordFlight(record) {
    const local = await this.loadHistory();
    local.unshift(record);
    try {
      localStorage.setItem(HISTORY_KEY, JSON.stringify(local.slice(0, 50)));
    } catch {}
    try {
      await fetch("/api/history", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(record),
      });
    } catch {}
    return local.slice(0, 50);
  }

  async clearHistory() {
    try {
      localStorage.removeItem(HISTORY_KEY);
    } catch {}
    try {
      await fetch("/api/history", { method: "DELETE" });
    } catch {}
  }
}
