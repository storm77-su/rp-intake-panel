(() => {
  const fragment = location.hash.slice(1);
  let key = /^[A-Za-z0-9_-]{43}$/.test(fragment) ? fragment : '';
  const storageKey = 'rp-cabinet-session';
  const backend = document.body.dataset.cabinetOrigin || location.origin;
  const loginScreen = document.querySelector('main').cloneNode(true);
  const loginTitle = document.title;
  let session = '';
  try { session = sessionStorage.getItem(storageKey) || ''; } catch {}

  let loading = false;

  function post(path, body, headers) {
    return fetch(new URL(path, backend), { method: 'POST', body, headers, credentials: 'omit', redirect: 'error' });
  }

  function remember(value) {
    session = value;
    try {
      if (value) sessionStorage.setItem(storageKey, value);
      else sessionStorage.removeItem(storageKey);
    } catch {}
  }

  function message(content) {
    const main = document.querySelector('main');
    let note = main.querySelector('#team-status, .team-message');
    if (!note) {
      note = document.createElement('p');
      note.className = 'error-box team-message';
      note.setAttribute('role', 'alert');
      main.prepend(note);
    }
    note.textContent = content;
    note.hidden = false;
  }

  function returnToLogin(notice = '') {
    key = '';
    remember('');
    document.querySelector('main').replaceWith(loginScreen.cloneNode(true));
    document.title = loginTitle;
    if (notice) message(notice);
  }

  async function signIn(form) {
    if (loading) return;
    loading = true;
    const button = form.querySelector('button');
    button.disabled = true;
    try {
      const body = new URLSearchParams(new FormData(form));
      const response = await post('/team/login', body, { Accept: 'application/json' });
      if (response.ok) {
        const result = await response.json();
        remember(result.session);
      } else {
        const view = new DOMParser().parseFromString(await response.text(), 'text/html');
        message(view.querySelector('.error-box')?.textContent || 'Вход не выполнен. Попробуйте ещё раз.');
      }
    } catch {
      message('Не удалось связаться с сервером. Попробуйте ещё раз.');
    } finally {
      form.reset();
      button.disabled = false;
      loading = false;
    }
    if (session) {
      history.replaceState(null, '', location.pathname + location.search);
      await load(new URL('/admin', location.origin));
    }
  }

  async function signOut() {
    if (loading) return;
    loading = true;
    let notice = '';
    try {
      if (session) {
        const response = await post('/team/leave', new URLSearchParams({ session }));
        if (!response.ok) throw new Error('Сеанс не закрыт');
      }
    } catch {
      notice = 'Вы вышли на этом устройстве. Сервер не подтвердил завершение сеанса.';
    } finally {
      loading = false;
      returnToLogin(notice);
    }
  }

  function cabinetPath(href) {
    const route = new URL(href, location.origin);
    if (route.origin !== location.origin) return null;
    if (route.pathname === '/admin' || route.pathname.startsWith('/admin/applications/')) return route;
    return null;
  }

  async function load(route, review) {
    if (loading) return;
    loading = true;
    const body = new URLSearchParams(review);
    body.set('view', route.pathname + route.search);
    body.set(key ? 'key' : 'session', key || session);
    if (review) body.set('intent', 'review');

    try {
      const response = await post('/team/view', body);
      if (response.status === 403) {
        returnToLogin(key ? 'Ссылка недействительна. Войдите по паролю.' : 'Сеанс завершён. Введите пароль ещё раз.');
        return;
      }
      const view = new DOMParser().parseFromString(await response.text(), 'text/html');
      const main = view.querySelector('main');
      if (!main) throw new Error('В ответе нет содержимого кабинета.');
      document.querySelector('main').replaceWith(main);
      document.title = view.title;
      window.scrollTo(0, 0);
    } catch {
      message('Не удалось открыть кабинет. Попробуйте ещё раз.');
    } finally {
      loading = false;
    }
  }

  document.addEventListener('click', (event) => {
    if (!key && !session) return;
    const anchor = event.target.closest('a[href]');
    if (!anchor || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || anchor.target === '_blank') return;
    const route = cabinetPath(anchor.href);
    if (!route) return;
    event.preventDefault();
    load(route);
  });

  document.addEventListener('submit', (event) => {
    const form = event.target;
    const action = new URL(form.action, location.origin);
    if (action.origin === location.origin && action.pathname === '/team/login') {
      event.preventDefault();
      signIn(form);
      return;
    }
    if (action.origin === location.origin && action.pathname === '/team/leave') {
      event.preventDefault();
      signOut();
      return;
    }
    if (!key && !session) return;
    const route = cabinetPath(form.action);
    if (!route) return;
    event.preventDefault();
    const fields = new FormData(form);
    if (form.method === 'get') {
      route.search = new URLSearchParams(fields).toString();
      load(route);
    } else {
      load(route, fields);
    }
  });

  if (key || session) {
    history.replaceState(null, '', location.pathname + location.search);
    load(new URL('/admin', location.origin));
  }
})();
