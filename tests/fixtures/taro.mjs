const storage = new Map()

export default {
  getStorageSync: key => storage.get(key),
  setStorageSync: (key, value) => storage.set(key, value),
  removeStorageSync: key => storage.delete(key),
  getCurrentPages: () => [],
  navigateTo: async () => {},
  login: async () => ({ code: 'test-code' }),
  request: async () => { throw new Error('Unexpected request') },
}
