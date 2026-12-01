const fs = require('fs');
const content = fs.readFileSync('src/frontend/index.jsx', 'utf8');
const lines = content.split('\n');
const line = lines[1226];

// Build the entity string character by character
const entity = String.fromCharCode(38) + 'lt' + String.fromCharCode(59); // <
const fixedLine = line.replace(
  'Support ' + String.fromCharCode(60) + ' 0.2', 
  'Support ' + entity + ' 0.2'
);
lines[1226] = fixedLine;

fs.writeFileSync('src/frontend/index.jsx', lines.join('\n'), 'utf8');
console.log('Fixed line 1227');
console.log('Entity chars:', [...entity].map(c => c.charCodeAt(0)));