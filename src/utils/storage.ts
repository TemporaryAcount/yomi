import { Preferences } from '@capacitor/preferences';

/**
 * Dual-persistence storage helper: reads synchronously from localStorage
 * for zero-flicker hydration, and mirrors asynchronously to Capacitor Preferences
 * for native Android/iOS persistence.
 */
export const yomiStorage = {
  getSync(key: string): string | null {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  },

  async getAsync(key: string): Promise<string | null> {
    const local = this.getSync(key);
    if (local !== null) return local;
    try {
      const { value } = await Preferences.get({ key });
      if (value !== null) {
        try {
          window.localStorage.setItem(key, value);
        } catch {
          // Ignore quota errors
        }
      }
      return value;
    } catch {
      return local;
    }
  },

  async set(key: string, value: string): Promise<void> {
    try {
      window.localStorage.setItem(key, value);
    } catch {
      // Ignore storage errors
    }
    try {
      await Preferences.set({ key, value });
    } catch {
      // Ignore when running outside native shell if Preferences fails
    }
  },

  async remove(key: string): Promise<void> {
    try {
      window.localStorage.removeItem(key);
    } catch {
      // Ignore
    }
    try {
      await Preferences.remove({ key });
    } catch {
      // Ignore
    }
  },
};
