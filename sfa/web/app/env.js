// A bundler-less library reads process.env.NODE_ENV. This was an inline script in index.html, which the page's own policy (script-src 'self') blocks.
window.process = { env: { NODE_ENV: 'production' } };
