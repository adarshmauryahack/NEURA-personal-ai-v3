# NEURA Personal AI V3 update
Replace the matching root files: server.js, index.html, package.json.
Keep Render Environment Variables; never upload .env or secrets to GitHub.
Render build: npm install && mkdir -p public && cp index.html public/index.html
Render start: npm start
Supports text/code files only (.py, .js, .ts, .html, .css, .json, .txt, .md, .csv, .xml, .yaml, .sql, .sh etc), max 120 KB.
PDF, DOCX, images and scanned documents are not supported. Uploaded content is sent to your configured AI provider. Do not upload passwords, API keys or private data. Code is not executed. Original files are not overwritten.
