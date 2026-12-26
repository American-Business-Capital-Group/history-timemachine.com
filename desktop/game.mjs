// Copies the game from the website's folder and leaves out the tags that only a website needs.
import fs from 'node:fs';
fs.mkdirSync('game', { recursive: true });
const page = fs.readFileSync('../docs/index.html', 'utf8').replace(/<link rel="(?:canonical|icon|apple-touch-icon|manifest)"[^>]*>|<meta (?:property="og:|name="twitter:)[^>]*>/g, '');
if (!page.includes('id="pack"')) throw new Error('docs/index.html does not hold the game');
fs.writeFileSync('game/index.html', page);
for (const f of ['credits.txt', 'licenses.txt']) fs.copyFileSync('../docs/' + f, 'game/' + f);
