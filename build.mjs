import { statSync } from 'node:fs';
const required = ['index.html','styles.css','app.js','account.js','ears.js','ears.bin','ears.json','font.css','ar400.ttf','ar700.ttf','headphones.png','before.webp','after.webp','mark.svg','peaks.json','tones.wav'];
for (const name of required) {
  const f = new URL('./dist/'+name, import.meta.url);
  if (!statSync(f).isFile() || !statSync(f).size) throw new Error('Missing or empty asset: '+name);
}
console.log('PASS: all required prebuilt website assets are present');
