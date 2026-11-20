import { describe, expect, it } from 'vitest';
import { fileURLToPath } from 'node:url';
import { loadCatalog, CatalogError } from '../src/catalog.js';

const fx = (n: string) => fileURLToPath(new URL(`./fixtures/${n}`, import.meta.url));

describe('loadCatalog', () => {
  it('loads valid rules and indexes by id', () => {
    const { rules, byId } = loadCatalog(fx('catalog-valid'));
    expect(rules.length).toBe(2);
    expect(byId.get('SEC-001')!.source.endsWith('security.yaml')).toBe(true);
    expect(byId.get('API-001')!.waivable).toBe(true);
  });

  it('reports every problem at once', () => {
    try {
      loadCatalog(fx('catalog-invalid'));
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(CatalogError);
      expect((e as CatalogError).problems.length).toBe(4);
    }
  });

  it('names the file on malformed YAML', () => {
    expect(() => loadCatalog(fx('catalog-malformed'))).toThrow(/broken\.yaml/);
  });
});
