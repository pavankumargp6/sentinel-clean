const fs = require('fs');
const content = fs.readFileSync('src/frontend/index.jsx', 'utf8');
const lines = content.split('\n');
console.log('Line 1227:', lines[1226]);
for (let i = 0; i < lines[1226].length; i++) {
  const c = lines[1226][i];
  console.log(`${i}: ${c.charCodeAt(0)} = '${c}'`);
}