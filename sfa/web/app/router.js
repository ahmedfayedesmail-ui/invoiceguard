// Hash routing. One route per capability page; an unknown route renders the not-found page rather than a blank
// screen, and a page that throws renders its own error state rather than leaving the shell empty.
// A route key is the path without its query. The router says so once, and hands a page its parameters as ctx.params,
// so a page that needs a finding key does not parse the address itself: a second parser is a second router.
export function routeOf(hash) {
  const raw = String(hash || '').replace(/^#/, '') || '/';
  const qi = raw.indexOf('?');
  return {
    path: (qi < 0 ? raw : raw.slice(0, qi)) || '/',
    query: qi < 0 ? '' : raw.slice(qi + 1),
    params: new URLSearchParams(qi < 0 ? '' : raw.slice(qi + 1)),
  };
}

export function createRouter({ routes, view, nav, onError }) {
  const render = async () => {
    const { path, query, params } = routeOf(location.hash);
    const route = routes.find((r) => r.path === path) ?? routes.find((r) => r.path === '*');
    for (const a of nav.querySelectorAll('a')) {
      if (a.dataset.path === route?.path) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    }
    view.replaceChildren();
    try {
      const node = await route.render({ navigate, path, query, params });
      view.append(node);
    } catch (e) {
      view.append(onError(e, path));
    }
    view.focus();
  };
  const navigate = (path) => { if (location.hash !== '#' + path) location.hash = path; else render(); };
  window.addEventListener('hashchange', render);
  return { render, navigate };
}
