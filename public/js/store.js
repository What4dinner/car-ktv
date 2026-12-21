// 车机浏览器可能禁用 localStorage，失败时退回内存
const mem = new Map();
export const store = {
  get(k) { try { return localStorage.getItem("lyr_" + k) ?? mem.get(k) ?? null; } catch { return mem.get(k) ?? null; } },
  set(k, v) { mem.set(k, String(v)); try { localStorage.setItem("lyr_" + k, v); } catch { /* 只保留在内存 */ } },
  del(...ks) { for (const k of ks) { mem.delete(k); try { localStorage.removeItem("lyr_" + k); } catch { /* 同上 */ } } }
};
