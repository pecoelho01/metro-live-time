/** O Node 26 expõe um `localStorage` global sem ficheiro, que tapa o do jsdom: os testes usam este. */
export function createMemoryStorage() {
  const entries = new Map<string, string>();

  return {
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, storedText: string) => { entries.set(key, storedText); },
    removeItem: (key: string) => { entries.delete(key); },
  };
}
