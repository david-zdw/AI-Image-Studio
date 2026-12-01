// Exact source maps alone cannot prove that Metro emitted the current component.
// Inspect effective JSX props inside the emitted __d factories and attribute them to their source.
const fs = require('node:fs');
const path = require('node:path');
const { parseSync, types } = require('@babel/core');
const { SourceMapConsumer } = require('source-map');
const ui = file => `src/ui/${file}.js`;
const library = file => `src/library/${file}.js`;
const requiredSources = [
  'index.js', 'App.js', 'src/bridge/studio.js',
  ...['Home', 'Panels', 'Studio', 'HomeSides', 'useImeVisibility', 'HomeMentions', 'OutputPanel', 'LensPanel', 'LensPreview',
    'wheelFeedback', 'GoSegmented', 'GoSheet', 'AppDialog', 'TabBar', 'Results', 'ResultTaskStrip', 'ResultWorkActions', 'Viewer', 'ZoomPhoto', 'SettingsPanel', 'GoHub'].map(ui),
  ...['CaseGrid', 'InspirationPage', 'CardFavorite', 'CaseStudy', 'LibraryPanel', 'LibraryViews', 'dimensions'].map(library),
];
const interactions = [
  [ui('Home'), 'id', ['home-options', 'home-lens', 'home-mention', 'home-run', 'home-channel', 'home-inspiration']],
  [ui('Home'), 'testID', ['home-dock-summary', 'home-submit-actions']],
  [ui('HomeSides'), 'testID', ['home-channel-list']],
  [ui('HomeMentions'), 'testID', ['home-mention-suggestions']],
  [ui('Studio'), 'testID', ['home-channel-sheet', 'home-inspiration-sheet']],
  [ui('GoSheet'), 'testID', ['go-sheet-host-overlay', 'go-sheet-backdrop']],
  [ui('AppDialog'), 'testID', ['app-dialog', 'app-dialog-title', 'app-dialog-message']],
  [ui('AppDialog'), 'id', ['app-dialog-cancel', 'app-dialog-confirm']],
  [ui('OutputPanel'), 'testID', ['output-sheet', 'output-apply']],
  [ui('LensPanel'), 'testID', ['lens-preview-slot', 'lens-controls', 'lens-pinned-wheels', 'lens-wheels', 'lens-apply']],
  [ui('ResultTaskStrip'), 'testID', ['results-task-scroll', 'results-task-veil', 'results-task-strip', 'results-task-feather']],
  [ui('Panels'), 'testID', ['pending-sheet', 'pending-retrieve']],
  [ui('Results'), 'testID', ['results-works-scroll', 'results-search-float', 'results-search-count']],
  [ui('Viewer'), 'testID', ['viewer-info']],
  [ui('Viewer'), 'buttonTestID', ['viewer-zoom']],
  [ui('ZoomPhoto'), 'testID', ['zoom-photo-touch']],
  [library('InspirationPage'), 'testID', ['inspiration-filters', 'inspiration-detail-photos', 'inspiration-photo-viewer']],
  [library('LibraryPanel'), 'testID', ['library-filters', 'library-detail-photos', 'library-photo-viewer']],
  [ui('SettingsPanel'), 'testID', ['settings-base-url', 'settings-path', 'settings-key', 'settings-save', 'settings-wheel-sound']],
];
const retiredSources = new Set([ui('HomePager'), ui('CreationPager')]);
const retiredNames = new Set(['HomePager', 'showInspiration', 'showChannels', 'home-pager', 'home-pager-track',
  'home-gesture-region', 'home-side-actions', 'home-side-dismiss', 'home-swipe-hint', 'results-latest',
  'CreationPager', 'CreationSide', 'creation-pager', 'creation-pager-track']);
const retiredPrefixes = ['home-page-', 'home-side-gesture-', 'home-side-return-', 'home-drawer-', 'results-history-row-', 'creation-pane-'];
const isRetired = value => retiredNames.has(value) || retiredPrefixes.some(prefix => value.startsWith(prefix));
const memberName = node => types.isIdentifier(node) ? node.name : types.isStringLiteral(node) ? node.value : null;
const componentName = node => types.isMemberExpression(node) ? memberName(node.property) : memberName(node);

// Metro lowers JSX spreads to Object.assign. An unknown source may override
// anything to its left, but literal own properties to its right are certain.
function effectiveProperties(props) {
  const proven = new Map();
  const assign = types.isCallExpression(props) && types.isMemberExpression(props.callee) &&
    !props.callee.computed && types.isIdentifier(props.callee.object, { name:'Object' }) &&
    types.isIdentifier(props.callee.property, { name:'assign' });
  const sources = assign && types.isObjectExpression(props.arguments[0]) ? props.arguments : [props];
  for (const source of sources) {
    if (!types.isObjectExpression(source)) { proven.clear(); continue; }
    for (const field of source.properties) {
      const key = !field.computed && memberName(field.key);
      if (!key) { proven.clear(); continue; }
      if (types.isObjectProperty(field)) proven.set(key, field.value); else proven.delete(key);
    }
  }
  return proven;
}

// Work with emitted code only. The additional checks describe narrowly scoped
// release contracts; mount tests cover interaction semantics and native layout.
function checkPreview14(controls, calls) {
  let count = 0;
  function expect(file, description, ok) {
    if (!ok) throw Error(`Stale executable Metro factory: ${description} in ${file}`);
    count++;
  }
  const from = file => controls.filter(control => control.file === file);
  const prop = (control, key) => control?.props.get(key);
  const id = (control, key = 'testID') => prop(control, key)?.value;
  const withId = (file, value, key) => from(file).find(control => id(control, key) === value);
  const numeric = (control, node) => {
    const value = types.isIdentifier(node) ? control.constants.get(node.name) : node;
    return types.isNumericLiteral(value) ? value.value : undefined;
  };
  const styleProp = (control, style, key) => {
    if (!types.isMemberExpression(style) || !types.isIdentifier(style.object)) return undefined;
    const styles = control.styles.get(style.object.name);
    const slot = effectiveProperties(styles).get(memberName(style.property));
    return effectiveProperties(slot).get(key);
  };
  const styleEntries = node => types.isArrayExpression(node) ? node.elements : node ? [node] : [];
  const dimension = (control, style, key) => numeric(control, styleProp(control, style, key));
  const callback = node => types.isIdentifier(node) && !['undefined','null'].includes(node.name) ||
    types.isMemberExpression(node) || types.isFunction(node) || types.isCallExpression(node) ||
    types.isConditionalExpression(node) && (callback(node.consequent) || callback(node.alternate));
  function invokes(node, name, argument, index = 0) {
    let found = false;
    if (node) types.traverseFast(node, child => {
      if (types.isCallExpression(child) && componentName(child.callee) === name &&
          (argument === undefined || types.isStringLiteral(child.arguments[index], {value:argument}))) found = true;
    });
    return found;
  }
  function nested(control, name, exact) {
    const child = prop(control, 'children');
    return child && controls.some(candidate => (exact === undefined || candidate === exact) &&
      candidate.factory === control.factory && candidate.component === name &&
      candidate.node.start >= child.start && candidate.node.end <= child.end);
  }

  const studio = ui('Studio'), home = ui('Home');
  expect(studio, 'missing direct Home mount with destination and generation callbacks', from(studio).some(control =>
    control.component === 'Home' && ['onOpen','onMain'].every(key => callback(prop(control, key)))));
  for (const [marker, component] of [['home-channel-sheet','ChannelPage'],['home-inspiration-sheet','InspirationPage']]) {
    const sheet = withId(studio, marker);
    expect(studio, `missing ${marker} content mount`, sheet?.component === 'Sheet' && nested(sheet, component));
  }
  for (const [marker, route] of [['home-channel','channel'],['home-inspiration','inspiration']]) {
    expect(home, `missing ${marker} destination action`, invokes(prop(withId(home, marker, 'id'), 'onPress'), 'openDestination', route));
  }
  const generate = withId(home, 'home-run', 'id');
  const run = styleEntries(prop(generate, 'faceStyle'))[0];
  const round = from(home).find(control => control.component === 'HomeKey' && styleEntries(prop(control, 'faceStyle'))
    .some(style => types.isMemberExpression(style) && memberName(style.property) === 'roundKey'));
  const roundFace = styleEntries(prop(round, 'faceStyle'))[0];
  const generateHeight = generate && dimension(generate, run, 'height');
  expect(home, 'generate and book must have the same visible height and a working generate action',
    invokes(prop(generate, 'onPress'), 'onMain') && round && generateHeight > 0 && generateHeight === dimension(round, roundFace, 'height') &&
    styleProp(generate, run, 'minHeight') === undefined);

  const inspiration = library('InspirationPage');
  for (const key of ['recommendations', 'favorites', 'filters']) {
    const action = withId(inspiration, `inspiration-${key}`);
    const face = styleEntries(prop(action, 'face'))[0];
    expect(inspiration, `inspiration-${key} must wire a 36dp action face`, action?.component === 'HubTarget' &&
      callback(prop(action, 'onPress')) && dimension(action, face, 'width') === 36 && dimension(action, face, 'height') === 36);
  }
  const shelfFile = library('LibraryViews'), shelf = withId(shelfFile, 'library-shelf-scroll');
  const scrollEnabled = prop(shelf, 'scrollEnabled'), horizontal = prop(shelf, 'horizontal');
  expect(shelfFile, 'missing scrollable vertical library-shelf-scroll filling the viewport', shelf?.component === 'ScrollView' &&
    types.isMemberExpression(prop(shelf, 'style')) && componentName(prop(shelf, 'style')) === 'absoluteFillObject' &&
    (scrollEnabled === undefined || types.isBooleanLiteral(scrollEnabled, {value:true})) &&
    (horizontal === undefined || types.isBooleanLiteral(horizontal, {value:false})));
  const libraryPanel = library('LibraryPanel');
  const libraryModal = withId(libraryPanel, 'library-modal'), viewport = withId(libraryPanel, 'library-viewport');
  expect(libraryPanel, 'missing interactive Shelf or bounded library Modal viewport',
    from(libraryPanel).some(control => control.component === 'Shelf' && callback(prop(control, 'onSource'))) &&
    libraryModal?.component === 'Modal' && callback(prop(libraryModal, 'onRequestClose')) &&
    nested(libraryModal, 'View', viewport) && dimension(viewport, prop(viewport, 'style'), 'flex') === 1);

  const results = ui('Results'), work = ui('ResultWorkActions'), bridge = 'src/bridge/studio.js';
  expect(studio, 'missing single native handoff for an approved generation',
    calls.some(call => call.file === studio && call.name === 'submitConfirmed' && call.args.length === 1) &&
    calls.some(call => call.file === bridge && call.name === 'json' && types.isStringLiteral(call.args[0], {value:'submitConfirmed'}) && invokes(call.args[1], 'stringify')));
  const resultsMount = from(studio).find(control => control.component === 'Results');
  expect(studio, 'missing Results delete, share or copy bridge',
    types.isIdentifier(prop(resultsMount, 'onDeleteWorks'), {name:'deleteWorks'}) &&
    componentName(prop(resultsMount, 'onShareWork')) === 'shareImage' && componentName(prop(resultsMount, 'onCopyPrompt')) === 'copyText' &&
    calls.some(call => call.file === studio && call.name === 'removeWorks') && calls.some(call =>
      call.file === bridge && call.name === 'json' && types.isStringLiteral(call.args[0], {value:'removeWorks'}) && invokes(call.args[1], 'stringify')));
  const works = withId(results, 'results-works-scroll');
  const inRenderItem = control => control.node.start >= (prop(works, 'renderItem')?.start ?? Infinity) &&
    control.node.end <= prop(works, 'renderItem')?.end;
  expect(results, 'missing WorkTile long-press or selection toggle in gallery renderer', from(results).some(control =>
    control.component === 'WorkTile' && inRenderItem(control) && invokes(prop(control, 'onLongPress'), 'onLongPress') &&
    invokes(prop(control, 'onPress'), 'onPressPhoto') && prop(control, 'multi') && prop(control, 'selected')));
  expect(results, 'missing mounted selection bar with the batch delete handler', from(results).some(control =>
    control.component === 'WorkSelectionBar' && callback(prop(control, 'onCancel')) && invokes(prop(control, 'onDelete'), 'requestDelete')));
  const menu = withId(work, 'results-work-menu');
  const menuContent = from(work).find(control => control.component === 'WorkMenu' && nested(menu, 'WorkMenu', control));
  expect(work, 'missing mounted work menu with single-work actions', menu?.component === 'Sheet' && callback(prop(menu, 'onClose')) &&
    invokes(prop(menuContent, 'onDelete'), 'requestDelete') && invokes(prop(menuContent, 'onShare'), 'runMenuAction', 'share', 1) &&
    invokes(prop(menuContent, 'onCopy'), 'runMenuAction', 'copy', 1) && callback(prop(menuContent, 'onMulti')));
  for (const [action, handler] of [['delete','onDelete'], ['share','onShare'], ['copy-prompt','onCopy'], ['multiselect','onMulti']]) {
    expect(work, `missing work menu option wired to ${handler}`, calls.some(call => call.file === work && call.name === 'option' &&
      types.isStringLiteral(call.args[0], {value:`results-menu-${action}`}) && types.isIdentifier(call.args[4], {name:handler})));
  }
  expect(work, 'missing actionable selection delete or confirmation',
    withId(work, 'results-selection-delete')?.component === 'Action' && callback(prop(withId(work, 'results-selection-delete'), 'onPress')) &&
    from(work).some(control => control.component === 'AppDialog' && prop(control, 'dialog')) &&
    calls.some(call => call.file === work && call.name === 'onDeleteWorks' && call.args.length === 1));

  const settings = ui('SettingsPanel'), hub = ui('GoHub'), profile = withId(settings, 'settings-profile-section');
  expect(settings, 'missing compact setting and its forwarding to HubRow', profile?.component === 'Disclosure' &&
    types.isBooleanLiteral(prop(profile, 'compact'), {value:true}) && from(settings).some(control =>
      control.component === 'HubRow' && types.isIdentifier(prop(control, 'compact'), {name:'compact'})));
  expect(hub, 'compact channel metadata must be a single ellipsized line', from(hub).some(control => {
    const lines = prop(control, 'numberOfLines'), marker = prop(control, 'testID');
    return control.component === 'Text' && types.isConditionalExpression(lines) && types.isIdentifier(lines.test, {name:'compact'}) &&
      types.isNumericLiteral(lines.consequent, {value:1}) && types.isConditionalExpression(marker) &&
      types.isTemplateLiteral(marker.consequent) && marker.consequent.quasis.at(-1)?.value.cooked === '-meta' &&
      prop(control, 'ellipsizeMode')?.value === 'tail';
  }));
  return count;
}

function verify(root, bundleFile, mapFile) {
  const localPath = (name, base = '') => path.relative(root, path.resolve(root, base, name)).split(path.sep).join('/');
  const seen = new Set();
  const map = JSON.parse(fs.readFileSync(mapFile, 'utf8'));
  function walk(part) {
    for (const [i, name] of (part.sources || []).entries()) {
      const local = localPath(name, part.sourceRoot);
      if (!/^(?:index\.js|App\.js|src\/.+\.[cm]?[jt]sx?)$/.test(local)) continue;
      if (retiredSources.has(local)) throw Error(`Obsolete application source in Metro graph: ${local}`);
      const file = path.resolve(root, local);
      if (typeof part.sourcesContent?.[i] !== 'string' || part.sourcesContent[i] !== fs.readFileSync(file, 'utf8')) {
        throw Error(`Metro source differs from working tree: ${local}`);
      }
      seen.add(local);
    }
    for (const section of part.sections || []) walk(section.map);
  }
  walk(map);
  for (const file of requiredSources) if (!seen.has(file)) throw Error(`Missing application source in Metro graph: ${file}`);

  const js = fs.readFileSync(bundleFile, 'utf8');
  const ast = parseSync(js, { configFile: false, babelrc: false, sourceType: 'script' });
  const mapping = new SourceMapConsumer(map);
  const sourceAt = node => {
    const source = mapping.originalPositionFor(node.loc.start).source;
    return source ? localPath(source) : null;
  };
  const markerKey = (file, prop, value) => `${file}:${prop}=${value}`;
  const expected = new Map(interactions.flatMap(([file, prop, values]) => values.map(value => [markerKey(file, prop, value), { file, prop, value }])));
  const markerValues = new Set([...expected.values()].map(({value}) => value));
  const releaseFiles = new Set([ui('Home'), ui('Studio'), ui('Results'), ui('ResultWorkActions'), ui('GoHub'), ui('SettingsPanel'),
    library('InspirationPage'), library('LibraryPanel'), library('LibraryViews')]);
  const releaseCalls = new Set(['removeWorks', 'json', 'option', 'onDeleteWorks', 'submitConfirmed']);
  const controls = [], calls = [];
  let mountedDialog = false;
  for (const statement of ast.program.body) {
    if (!types.isExpressionStatement(statement) || !types.isCallExpression(statement.expression)) continue;
    const factory = statement.expression;
    const fn = factory.arguments[0];
    if (!types.isIdentifier(factory.callee, {name: '__d'}) || !types.isFunctionExpression(fn)) continue;
    const constants = new Map(), styles = new Map();
    for (const declaration of fn.body.body) {
      if (!types.isVariableDeclaration(declaration)) continue;
      for (const {id, init} of declaration.declarations) {
        if (!types.isIdentifier(id)) continue;
        if (types.isNumericLiteral(init)) constants.set(id.name, init);
        if (types.isCallExpression(init) && types.isMemberExpression(init.callee) && memberName(init.callee.property) === 'create' &&
            componentName(init.callee.object) === 'StyleSheet') styles.set(id.name, init.arguments[0]);
      }
    }
    types.traverseFast(fn, node => {
      const value = types.isIdentifier(node) ? node.name : types.isStringLiteral(node) ? node.value :
        types.isTemplateElement(node) ? node.value.cooked : null;
      if (value && isRetired(value)) throw Error(`Obsolete executable Metro interaction: ${value}`);
      if (!types.isCallExpression(node)) return;
      const callee = types.isSequenceExpression(node.callee) ? node.callee.expressions.at(-1) : node.callee;
      const name = componentName(callee);
      if (releaseCalls.has(name)) calls.push({file: sourceAt(node), name, args: node.arguments});
      if (!['jsx', 'jsxs', 'jsxDEV'].includes(name)) return;
      const props = effectiveProperties(node.arguments[1]);
      const file = sourceAt(node);
      const tag = node.arguments[0];
      // Default component imports emitted by Metro have the form _Home.default.
      const component = types.isMemberExpression(tag) && memberName(tag.property) === 'default' ?
        memberName(tag.object)?.replace(/^_/, '') : componentName(tag);
      if (releaseFiles.has(file)) controls.push({file, factory, node, component, props, constants, styles});
      if (props.has('dialog') && component === 'AppDialog' && file === ui('Studio')) mountedDialog = true;
      for (const [prop, val] of props) {
        if (!types.isStringLiteral(val) || !markerValues.has(val.value)) continue;
        expected.delete(markerKey(sourceAt(val), prop, val.value));
      }
    });
  }
  for (const {file, prop, value} of expected.values()) throw Error(`Stale executable Metro factory: missing ${prop}=${value} in ${file}`);
  if (!mountedDialog) throw Error(`Stale executable Metro factory: missing AppDialog mount in ${ui('Studio')}`);
  const releaseChecks = checkPreview14(controls, calls);
  return {sourceModules: seen.size, interactionMarkers: 1 + releaseChecks + interactions.reduce((n, [, , values]) => n + values.length, 0)};
}
module.exports = function checkBundle(root, js, map) {
  const check = verify(root, js, map);
  console.log(`Matched ${check.sourceModules} app sources and ${check.interactionMarkers} executable interaction markers`);
  return check;
};
if (require.main === module) {
  const [root, js, map] = process.argv.slice(2);
  if (!root || !js || !map) throw Error('Usage: node verify-bundle-sources.cjs <mobile root> <Metro JS> <Metro map>');
  module.exports(path.resolve(root), js, map);
}
