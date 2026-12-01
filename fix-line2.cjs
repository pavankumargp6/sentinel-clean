const fs = require('fs');
const content = fs.readFileSync('src/frontend/index.jsx', 'utf8');
const lines = content.split('\n');

// Line 1227 is index 1226
const line = lines[1226];
// Replace the literal < with < in "Support < 0.2"
// Using String.fromCharCode to ensure we match the literal < character
const fixedLine = line.replace('Support ' + String.fromCharCode(60) + ' 0.2', 'Support < 0.2');
lines[1226] = fixedLine;

fs.writeFileSync('src/frontend/index.jsx', lines.join('\n'), 'utf8');
console.log('Fixed line 1227');