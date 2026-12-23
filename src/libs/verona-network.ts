type Route = { path: string; meta: { i18n?: unknown } };

// Rebuild the destination from a configured public list route. The address,
// record identifier, query and fragment all belong to the original network.
export function networkSection(
  path: string,
  routes: readonly Route[],
  features: readonly string[] | undefined
) {
  const prefix = '/:chain/';
  const section = path.split(/[?#]/, 1)[0].split('/')[2];
  const list = routes.find(
    (route) =>
      typeof route.meta.i18n === 'string' &&
      route.path.startsWith(prefix) &&
      route.path.split('/')[2] === section &&
      !route.path.slice(prefix.length).includes(':') &&
      features?.includes(route.meta.i18n)
  );
  if (list) {
    return {
      path: list.path.replace(':chain', 'verona'),
      title: 'module.' + list.meta.i18n,
    };
  }
  // The other explorer owns the account entry point and its wallet state.
  return { path: '/', title: 'account.acc' };
}
