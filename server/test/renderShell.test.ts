// Aperçu des liens partagés : noms de clubs et infos du stade (modifiables par les modérateurs)
// sont insérés comme du texte échappé, sans jamais recopier de morceaux de la page.
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { renderShell } from '../src/routes/share';

const DIST = mkdtempSync(join(tmpdir(), 'fantravel-shell-'));
writeFileSync(join(DIST, 'index.html'), '<html><head><title>FanTravel</title></head><body><div id="root"></div></body></html>');

describe('aperçu des liens (renderShell)', () => {
  it('un « $ » dans le titre ou la description reste du texte', () => {
    const html = renderShell(DIST, { title: "Porte $' et $`", description: 'Accès $& et $1', url: 'https://fantravel.app/' });
    expect(html).toContain("<title>Porte $&#39; et $`</title>");
    expect(html).toContain('<meta name="description" content="Accès $&amp; et $1" />');
    // Une seule page : ni titre ni en-tête recopiés.
    expect(html.match(/<title>/g)).toHaveLength(1);
    expect(html.match(/<html>/g)).toHaveLength(1);
  });
});
