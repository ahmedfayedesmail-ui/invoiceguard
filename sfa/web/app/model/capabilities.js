// THE REGISTRY. One array, and every rail item, tab, breadcrumb and route guard reads it. No screen declares its own nav
// entry, so a screen cannot be named two things and cannot appear in one place and not another.
//
// `state` is 'shipped' or 'hidden'. Nothing renders for hidden: no greyed item, no tooltip promising later, no "soon".
// The rail ships short and grows; a capability flips its own state to shipped on the day it closes.
//
// The order of GROUPS is fixed and a group heading renders only when the group has at least one shipped item.
// A capability adds its item to its group; it never creates a group, never moves an item, never renumbers a tab.

export const GROUPS = ['understand', 'advanced', 'setup'];
export const GROUP_LABEL = { understand: 'Understand', advanced: 'Advanced', setup: 'Setup' };

export const CAPABILITIES = [
  { id: 'findings', label: 'What we found', group: 'understand', mode: 'simple', route: '/', state: 'shipped', tab: 1, tabLabel: 'Found', icon: 'overview' },
  // Hidden until it owns a screen: the /data page is the import screen, and two rail entries pointing at one page is the
  // defect the shell spec names (a screen cannot be named two things). It ships with its own route on the day the file
  // list exists; the tab number is reserved here so it does not renumber anything when it lands.
  { id: 'files', label: 'Your files', group: 'understand', mode: 'simple', route: null, state: 'hidden', tab: 2, tabLabel: 'Files', icon: 'sources' },
  { id: 'process', label: 'Process explorer', group: 'advanced', mode: 'advanced', route: '/process', state: 'shipped', icon: 'process' },
  { id: 'sources', label: 'Data sources', group: 'setup', mode: 'simple', route: '/data', state: 'shipped', icon: 'data' },
  // Modelled and not built. Hidden renders nothing at all, so the registry can name the plan without showing it.
  { id: 'cases', label: 'Cases that need you', group: 'understand', mode: 'simple', route: null, state: 'hidden', tab: 3, tabLabel: 'Cases' },
  { id: 'reports', label: 'Reports', group: 'understand', mode: 'simple', route: null, state: 'hidden', tab: 4, tabLabel: 'Reports' },
  { id: 'checks', label: 'Checks and rules', group: 'advanced', mode: 'advanced', route: null, state: 'hidden' },
  { id: 'people', label: 'People and access', group: 'setup', mode: 'simple', route: null, state: 'hidden' },
];

export const shipped = () => CAPABILITIES.filter((c) => c.state === 'shipped');
export const byId = (id) => CAPABILITIES.find((c) => c.id === id) || null;
/** The groups that have something shipped in this mode, in the fixed order. An empty group renders nothing, heading included. */
export function groupsFor(mode) {
  return GROUPS.map((g) => ({ id: g, label: GROUP_LABEL[g], items: shipped().filter((c) => c.group === g && (c.mode === 'simple' || mode === 'advanced')) }))
    .filter((g) => g.items.length);
}
/** The capability a route sits under. A screen cannot be added without landing somewhere in the registry. */
export const forRoute = (route) => shipped().find((c) => c.route === route) || null;
