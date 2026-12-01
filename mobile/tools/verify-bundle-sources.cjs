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
const componentName = node => (types.isMemberExpression(node) || types.isOptionalMemberExpression(node)) ? memberName(node.property) : memberName(node);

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
function checkPreview14(controls, calls, versionCode, modules) {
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
  const generate = withId(home, 'home-run', versionCode >= 17 ? 'testID' : 'id');
  const round = from(home).find(control => control.component === 'HomeKey' && styleEntries(prop(control, 'faceStyle'))
    .some(style => types.isMemberExpression(style) && memberName(style.property) === 'roundKey'));
  const roundFace = styleEntries(prop(round, 'faceStyle'))[0];
  const actions = modules.get(ui('FloatingActionKey'));
  const sharedFace = actionControl(controls, 'View', 'ActionKey');
  const run = versionCode >= 17 ? findNode(prop(sharedFace, 'style'), node =>
    types.isMemberExpression(node) && componentName(node) === 'generate') : styleEntries(prop(generate, 'faceStyle'))[0];
  const runModule = versionCode >= 17 ? actions : generate;
  const generateHeight = runModule && dimension(runModule, run, 'height');
  expect(home, 'generate and book must have the same visible height and a working generate action',
    invokes(prop(generate, 'onPress'), 'onMain') && round && generateHeight > 0 && generateHeight === dimension(round, roundFace, 'height') &&
    styleProp(runModule, run, 'minHeight') === undefined && (versionCode < 17 ||
      generate.component === 'GenerateActionKey' && types.isBooleanLiteral(prop(generate, 'floating'), {value:false})));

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

const actionFile = ui('FloatingActionKey');
const acrylicFile = ui('Acrylic');
const commandFile = ui('PromptCommandSheet');
const preview16Files = [actionFile, acrylicFile, commandFile, ui('Panels')];
const propOf = (control, key) => control?.props.get(key);
const ident = (node, name) => types.isIdentifier(node, {name});
const str = (node, value) => types.isStringLiteral(node, {value});
const yes = node => types.isBooleanLiteral(node, {value:true});
const within = (node, parent) => !!node && !!parent && node.start >= parent.start && node.end <= parent.end;
const callName = node => componentName(types.isSequenceExpression(node) ? node.expressions.at(-1) : node);
const findNode = (root, accepts) => {
  let result;
  if (root) types.traverseFast(root, node => { if (!result && accepts(node)) result = node; });
  return result;
};
const callIn = (node, name, predicate = () => true) => findNode(node, n =>
  (types.isCallExpression(n) || types.isOptionalCallExpression(n)) && callName(n.callee) === name && predicate(n));
const memberOf = (node, object, key) => types.isMemberExpression(node) && !node.computed &&
  ident(node.object, object) && memberName(node.property) === key;
const directChildren = control => {
  const children = propOf(control, 'children');
  return types.isArrayExpression(children) ? children.elements : children ? [children] : [];
};
const actionControl = (controls, component, owner) => controls.find(c => c.file === actionFile && c.component === component && c.owner === owner);
const namedBinding = (owner, name) => findNode(owner, n => types.isVariableDeclarator(n) && ident(n.id, name))?.init;
const defaulted = (owner, name, value) => !!findNode(owner, n => types.isAssignmentPattern(n) && ident(n.left, name) && str(n.right, value)) || (() => {
  const init = namedBinding(owner, name);
  return types.isConditionalExpression(init) && types.isBinaryExpression(init.test, {operator:'==='}) &&
    types.isIdentifier(init.test.left) && ident(init.test.right, 'undefined') && str(init.consequent, value) &&
    ident(init.alternate, init.test.left.name) && componentName(namedBinding(owner, init.test.left.name)) === name;
})();
function styleValue(module, slot, key) {
  if (!module) return undefined;
  for (const styles of module.styles.values()) {
    const val = effectiveProperties(effectiveProperties(styles).get(slot)).get(key);
    if (val) return val;
  }
}
function scalar(node, module, modules, depth = 0) {
  if (depth > 10 || !node) return undefined;
  const calc = (n, m = module) => scalar(n, m, modules, depth + 1);
  if (types.isNumericLiteral(node)) return node.value;
  if (types.isAssignmentExpression(node, {operator:'='})) return calc(node.right);
  if (types.isUnaryExpression(node, {operator:'-'})) return -calc(node.argument);
  if (types.isBinaryExpression(node, {operator:'/'})) return calc(node.left) / calc(node.right);
  if (types.isBinaryExpression(node, {operator:'-'})) return calc(node.left) - calc(node.right);
  if (types.isIdentifier(node)) return calc(module?.bindings.get(node.name));
  if (types.isMemberExpression(node) && !node.computed) {
    const name = memberName(node.property);
    if (name?.startsWith('ACRYLIC_')) return calc(modules.get(acrylicFile)?.bindings.get(name), modules.get(acrylicFile));
  }
}

// Check the live merge/nesting and handler paths in the attributed executable
// factories, not translated labels, marker text, comments, or only sourcesContent.
function checkPreview16(controls, modules, versionCode) {
  let count = 0;
  const expect = (file, desc, ok) => {
    if (!ok) throw Error(`Stale executable Metro factory: ${desc} in ${file}`);
    count++;
  };
  const by = (file, component, owner) => controls.filter(c => c.file === file && c.component === component && (!owner || c.owner === owner));
  const id = (file, component, marker, key = 'testID') => by(file, component).find(c => str(propOf(c, key), marker));
  const fn = (file, name) => modules.get(file)?.functions.get(name);
  const style = (control, name) => findNode(propOf(control, 'style'), node =>
    types.isMemberExpression(node) && memberName(node.property) === name && control.styles.has(memberName(node.object)));
  const styled = (control, slot, key, value) => {
    const ref = style(control, slot);
    return !!ref && str(effectiveProperties(effectiveProperties(control.styles.get(memberName(ref.object))).get(slot)).get(key), value);
  };
  const prefix = (c, key, text) => types.isTemplateLiteral(propOf(c, key)) && propOf(c, key).quasis[0]?.value.cooked === text &&
    propOf(c, key).expressions.length === 1 && ident(propOf(c, key).expressions[0], 'name');
  const invokesWith = (node, name, arg) => callIn(node, name, call => ident(call.arguments[0], arg));
  const returned = c => c && findNode(fn(c.file, c.owner), node => types.isReturnStatement(node) && within(c.node, node.argument));

  const home = ui('Home');
  const dock = id(home, 'View', 'home-dock-row');
  const channel = id(home, 'RoundKey', 'home-channel', 'id'), lens = id(home, 'RoundKey', 'home-lens', 'id');
  const pill = by(home, 'PagePill', 'Home').find(c => directChildren(dock).includes(c.node));
  const options = id(home, 'HomeKey', 'home-options', 'id');
  const round = by(home, 'HomeKey', 'RoundKey')[0], mode = propOf(round, 'material');
  expect(home, 'three dock controls must mount the compact shadow path', channel && lens && pill &&
    [channel, lens].every(c => directChildren(dock).includes(c.node) && yes(propOf(c, 'raised'))) &&
    [channel, lens, pill, options].every(c => propOf(c, 'onPress')) && options?.owner === 'PagePill' &&
    str(propOf(options, 'material'), 'dock') && types.isConditionalExpression(mode) && ident(mode.test, 'raised') &&
    str(mode.consequent, 'dock') && ident(mode.alternate, 'undefined'));
  const homeFace = by(home, 'View', 'HomeKey').find(c => types.isTemplateLiteral(propOf(c, 'testID')));
  const keyShadow = by(home, 'HomeShadow', 'HomeKey')[0], writer = id(home, 'View', 'home-writing-pane');
  const writerShadow = by(home, 'HomeShadow', 'Home').find(c => directChildren(writer).includes(c.node));
  const keyGuard = directChildren(homeFace).find(node => types.isLogicalExpression(node, {operator:'&&'}) && node.right === keyShadow?.node);
  const material = keyGuard?.left;
  expect(home, 'only dock faces may use compact shadow; writing pane keeps full shadow', keyShadow && yes(propOf(keyShadow, 'compact')) &&
    types.isBinaryExpression(material, {operator:'==='}) && ident(material.left, 'material') && str(material.right, 'dock') &&
    writerShadow && (propOf(writerShadow, 'compact') === undefined || types.isBooleanLiteral(propOf(writerShadow, 'compact'), {value:false})));
  const shadow = by(home, 'Acrylic', 'HomeShadow')[0], variant = propOf(shadow, 'variant'), shadowStyle = propOf(shadow, 'style');
  expect(home, 'Home shadow must select matching compact material and four half-range insets', returned(shadow) &&
    types.isConditionalExpression(variant) && ident(variant.test, 'compact') && str(variant.consequent, 'compactContactShadow') &&
    str(variant.alternate, 'contactShadow') && types.isConditionalExpression(shadowStyle) && ident(shadowStyle.test, 'compact') &&
    componentName(shadowStyle.consequent) === 'compactShadow' && componentName(shadowStyle.alternate) === 'floatShadow' &&
    ['top','right','bottom','left'].every(edge => {
      const homeModule = modules.get(home);
      const full = scalar(styleValue(homeModule, 'floatShadow', edge), homeModule, modules);
      const compact = scalar(styleValue(homeModule, 'compactShadow', edge), homeModule, modules);
      return full === -8 && compact === full / 2;
    }));
  const acrylic = modules.get(acrylicFile), known = acrylic?.bindings.get('knownVariant');
  expect(acrylicFile, 'compact shadow must be accepted by the acrylic renderer', types.isNewExpression(known) && ident(known.callee, 'Set') &&
    types.isArrayExpression(known.arguments[0]) && ['contactShadow','compactContactShadow'].every(kind => known.arguments[0].elements.some(n => str(n, kind))) &&
    by(acrylicFile, 'NativeAcrylic', 'AcrylicLayer').some(c => ident(propOf(c, 'variant'), 'material')));

  const commands = id(home, 'PromptCommandSheet', 'home-command-sheet');
  const commandSheet = id(commandFile, 'GoSheet', 'home-command-sheet');
  expect(home, 'missing live prompt command sheet mounted from Home', commandSheet && (commands ||
    by(home, 'PromptCommandSheet', 'Home').some(c => propOf(c, 'prompt') && propOf(c, 'onChange') && propOf(c, 'onClose'))));
  const row = by(commandFile, 'View', 'PromptCommandSheet').find(c => prefix(c, 'testID', 'command-style-row-'));
  const toggle = by(commandFile, 'CheckRow', 'PromptCommandSheet').find(c => prefix(c, 'id', 'command-toggle-style-'));
  const slider = by(commandFile, 'WeightSlider', 'PromptCommandSheet').find(c => c.node === directChildren(row)[1]);
  const meter = by(commandFile, 'View', 'WeightSlider').find(c => style(c, 'weight'));
  const [track, readout] = directChildren(meter).map(node => controls.find(c => c.node === node));
  expect(commandFile, 'LoRA toggle, adjustable slider and numeric readout must stay on one row',
    styled(row, 'styleRow', 'flexDirection', 'row') && styled(row, 'styleRow', 'flexWrap', 'nowrap') &&
    toggle?.node === directChildren(row)[0] && propOf(toggle, 'onToggle') && slider && propOf(slider, 'onChange') &&
    styled(meter, 'weight', 'flexDirection', 'row') && styled(meter, 'weight', 'flexWrap', 'nowrap') &&
    track?.component === 'View' && str(propOf(track, 'accessibilityRole'), 'adjustable') && propOf(track, 'onResponderMove') &&
    readout?.component === 'Text' && style(readout, 'readout') && callIn(fn(commandFile, 'WeightSlider'), 'weightText') &&
    ident(propOf(readout, 'children'), 'text'));
  const manager = id(commandFile, 'GoSheet', 'command-style-manager');
  const addStyle = id(commandFile, 'SheetButton', 'command-new-style', 'id');
  const removeStyle = by(commandFile, 'SheetButton', 'PromptCommandSheet').find(c => prefix(c, 'id', 'command-delete-style-'));
  const dialog = id(commandFile, 'GoSheet', 'command-style-delete-confirmation');
  const dialogKey = versionCode >= 18 ? 'DialogActionKey' : 'SheetButton';
  const dialogKeyProp = versionCode >= 18 ? 'testID' : 'id';
  const cancel = id(commandFile, dialogKey, 'command-delete-cancel', dialogKeyProp);
  const confirm = id(commandFile, dialogKey, 'command-delete-confirm', dialogKeyProp);
  const sheet = fn(commandFile, 'PromptCommandSheet');
  const request = namedBinding(sheet, 'requestDelete'), persist = namedBinding(sheet, 'persist'), remove = namedBinding(sheet, 'remove');
  const qualifiedGuard = (mount, state) => findNode(sheet, n => types.isLogicalExpression(n, {operator:'&&'}) &&
    (ident(n.left, state) || types.isUnaryExpression(n.left, {operator:'!'}) &&
      types.isUnaryExpression(n.left.argument, {operator:'!'}) && ident(n.left.argument.argument, state)) && n.right === mount?.node);
  expect(commandFile, 'LoRA management and long-press must route through a cancellable delete confirmation', manager &&
    qualifiedGuard(manager, 'managing') && callIn(propOf(addStyle, 'onPress'), 'setManaging', n => yes(n.arguments[0])) &&
    within(addStyle?.node, namedBinding(sheet, 'footer')) && ident(propOf(commandSheet, 'footer'), 'footer') &&
    within(removeStyle?.node, propOf(manager, 'children')) && invokesWith(propOf(removeStyle, 'onPress'), 'requestDelete', 'name') &&
    invokesWith(propOf(toggle, 'onLongPress'), 'requestDelete', 'name') && invokesWith(request, 'setDeleting', 'ticket') &&
    !callIn(request, 'persist') && !callIn(request, 'remove') && yes(propOf(dialog, 'dialog')) && qualifiedGuard(dialog, 'deleting') &&
    within(cancel?.node, propOf(dialog, 'children')) && within(confirm?.node, propOf(dialog, 'children')) &&
    invokesWith(propOf(dialog, 'onClose'), 'cancelDelete', 'deleting') && invokesWith(propOf(cancel, 'onPress'), 'cancelDelete', 'deleting') &&
    invokesWith(propOf(confirm, 'onPress'), 'remove', 'deleting'));
  expect(commandFile, 'confirmed LoRA deletion must filter and persist the style list', callIn(remove, 'persist', c =>
    !!callIn(c.arguments[0], 'filter', filter => memberOf(filter.callee, 'entries', 'filter') && findNode(filter.arguments[0], n =>
      types.isBinaryExpression(n, {operator:'!=='}) && memberOf(n.left, 'entry', 'name') && memberOf(n.right, 'ticket', 'name')))) &&
    callIn(remove, 'delete', n => memberOf(n.arguments[0], 'ticket', 'name')) && callIn(remove, 'finishDelete') &&
    callIn(persist, 'savePromptCommandStyles', n => componentName(n.callee.object) === 'StudioResources' &&
      callIn(n.arguments[0], 'stringify', json => memberOf(json.callee, 'JSON', 'stringify') && ident(json.arguments[0], 'next'))));

  const panels = ui('Panels'), panel = fn(panels, 'PendingPanel');
  const pending = id(panels, 'Sheet', 'pending-sheet'), actions = namedBinding(panel, 'actions');
  const verification = by(panels, 'PendingVerificationActions', 'PendingPanel')[0];
  expect(panels, 'verification actions must mount in the refillable sheet footer only', ident(propOf(pending, 'footer'), 'actions') &&
    types.isConditionalExpression(actions) && ident(actions.test, 'refill') && actions.consequent === verification?.node &&
    callIn(namedBinding(panel, 'refill'), 'canRefillJob', n => ident(n.arguments[0], 'pending')) &&
    ['onRefresh','onRefill','onForget'].every(key => ident(propOf(verification, key), key)));
  const footer = id(panels, 'View', 'pending-actions');
  const centerRow = id(panels, 'View', 'pending-action-row');
  const secondaryRow = id(panels, 'View', 'pending-secondary-row');
  const geometry = fn(panels, 'PendingVerificationActions');
  const branch = directChildren(footer).find(n => types.isConditionalExpression(n) && ident(n.test, 'split'));
  const sym = findNode(namedBinding(geometry, 'middle'), n => types.isBinaryExpression(n, {operator:'*'}) && types.isNumericLiteral(n.left,{value:2}) &&
    types.isBinaryExpression(n.right, {operator:'+'}) && ident(n.right.left,'slot') && ident(n.right.right,'gap'));
  expect(panels, 'three pending controls must be centered with symmetric side slots and a narrow-width fallback',
    styled(footer, 'verificationActions', 'alignItems', 'center') && styled(centerRow, 'verificationRow', 'flexDirection', 'row') &&
    styled(centerRow, 'verificationRow', 'justifyContent', 'center') && branch?.alternate === centerRow?.node &&
    ['refresh','refill','forget'].every((name, index) => ident(directChildren(centerRow)[index], name)) &&
    within(secondaryRow?.node, branch?.consequent) && sym &&
    findNode(namedBinding(geometry, 'slot'), n => componentName(n) === 'ACTION_KEY_TARGET'));
  for (const [binding, tag, marker, handler, icon] of [
    ['refresh','RoundActionKey','pending-refresh','onRefresh','reset'],
    ['refill','GenerateActionKey','pending-regenerate','onRefill'],
    ['forget','RoundActionKey','pending-forget','onForget','trash'],
  ]) {
    const key = id(panels, tag, marker), width = effectiveProperties(propOf(key, 'style')).get('width');
    expect(panels, `miswired pending footer action ${marker}`, key && key.node === namedBinding(geometry, binding) &&
      ident(propOf(key, 'onPress'), handler) && propOf(key, 'floating') === undefined &&
      (icon ? str(propOf(key, 'icon'), icon) : yes(propOf(key, 'wrapLabel')) && ident(width, 'middle')) &&
      (binding === 'forget' ? yes(propOf(key, 'danger')) : propOf(key, 'danger') === undefined));
  }
  const gen = actionControl(controls, 'ActionKey', 'GenerateActionKey'), ring = actionControl(controls, 'ActionKey', 'RoundActionKey');
  const face = actionControl(controls, 'View', 'ActionKey'), float = actionControl(controls, 'Acrylic', 'ActionKey');
  const color = namedBinding(fn(actionFile, 'ActionKey'), 'color');
  const surface = findNode(propOf(face, 'style'), n => types.isObjectExpression(n) && effectiveProperties(n).has('backgroundColor'));
  const actionModule = modules.get(actionFile);
  const position = style(float, 'shadow');
  expect(actionFile, 'footer controls must share the themed floating ActionKey face and half-range shadow',
    returned(gen) && returned(ring) && (versionCode < 18 ? str(propOf(gen, 'icon'), 'spark') :
      defaulted(fn(actionFile, 'GenerateActionKey'), 'icon', 'spark') && ident(propOf(gen, 'icon'), 'icon')) && ident(propOf(gen, 'text'), 'text') &&
    types.isConditionalExpression(color) && ident(color.test, 'danger') &&
    (versionCode >= 18 ? findNode(color.alternate, n => memberOf(n, 't', 'onSoft')) : memberOf(color.alternate, 't', 'onSoft')) &&
    findNode(effectiveProperties(surface).get('backgroundColor'), n => memberOf(n, 't', 'on')) &&
    directChildren(face).some(n => types.isLogicalExpression(n, {operator:'&&'}) && ident(n.left, 'floating') && n.right === float?.node) &&
    str(propOf(float, 'variant'), 'compactContactShadow') && memberOf(propOf(float, 'tone'), 't', 'tone') &&
    memberOf(propOf(float, 'dark'), 't', 'dark') && position &&
    ['top','right','bottom','left'].every(edge => scalar(styleValue(actionModule, 'shadow', edge), actionModule, modules) === -4));
  return count;
}

const preview17Files = [ui('Studio'), ui('AppDialog'), ui('LensPanel'), ui('Results'), ui('Viewer'), ui('ZoomPhoto'), ui('wheelFeedback'), library('CardFavorite')];

function checkPreview17(controls, modules, factories) {
  const commandFile = ui('PromptCommandSheet'), actionFile = ui('FloatingActionKey');
  let count = 0;
  const expect = (file, desc, ok) => {
    if (!ok) throw Error(`Stale executable Metro factory: ${desc} in ${file}`);
    count++;
  };
  const by = (file, component, owner) => controls.filter(c => c.file === file && c.component === component && (!owner || c.owner === owner));
  const id = (file, component, marker, key = 'testID') => by(file, component).find(c => str(propOf(c, key), marker));
  const fn = (file, name) => modules.get(file)?.functions.get(name);
  const falseProp = (control, key) => types.isBooleanLiteral(propOf(control, key), {value:false});
  const nameIs = (node, name) => componentName(node) === name;
  const argIs = (node, name, arg) => callIn(node, name, c => ident(c.arguments[0], arg));
  const child = (parent, node) => directChildren(parent).includes(node?.node);
  const isStyle = (control, slot) => !!findNode(propOf(control, 'style'), n => types.isMemberExpression(n) &&
    nameIs(n, slot) && control.styles.has(memberName(n.object)));
  const style = (file, slot, key) => styleValue(modules.get(file), slot, key);
  const dp = (file, slot, key) => scalar(style(file, slot, key), modules.get(file), modules);
  const strStyle = (file, slot, key, value) => str(style(file, slot, key), value);
  const positiveReturn = node => !!findNode(node, n => types.isReturnStatement(n) && types.isBooleanLiteral(n.argument, {value:true}));

  const home = ui('Home'), studio = ui('Studio');
  const screen = id(home, 'View', 'home-page'), scroll = id(home, 'ScrollView', 'home-scroll');
  const composer = id(home, 'View', 'home-composer'), dock = id(home, 'View', 'home-dock-row');
  const writer = id(home, 'View', 'home-writing-pane'), zone = id(home, 'View', 'home-submit-zone');
  const rowRoot = fn(home, 'Home'), homeMount = by(studio, 'Home', 'Studio')[0];
  const gestures = new Set(['PanResponder','PanGestureHandler','GestureDetector','onTouchMove','onPanResponderMove',
    'onMoveShouldSetResponder','onMoveShouldSetResponderCapture','onStartShouldSetResponder','pagingEnabled','snapToOffsets']);
  expect(home, 'Home must be a direct tab with vertical scrolling and no lateral swipe handler', homeMount &&
    within(scroll?.node, propOf(screen, 'children')) && falseProp(scroll, 'horizontal') &&
    within(composer?.node, propOf(scroll, 'children')) && child(composer, dock) && child(composer, writer) &&
    !findNode(rowRoot, n => types.isIdentifier(n) && gestures.has(n.name)) &&
    by(home, 'ScrollView', 'Home').every(c => propOf(c, 'horizontal') === undefined || falseProp(c, 'horizontal')));
  const studioTabs = by(studio, 'TabBar', 'Studio')[0];
  const floated = namedBinding(fn(studio, 'Studio'), 'floating');
  const pageEq = (node, page) => types.isBinaryExpression(node, {operator:'==='}) && ident(node.left, 'page') && str(node.right, page);
  expect(studio, 'Home bottom navigation must be in flow instead of overlaid', ident(propOf(studioTabs, 'floating'), 'floating') &&
    types.isLogicalExpression(floated, {operator:'||'}) && pageEq(floated.left, 'inspiration') && pageEq(floated.right, 'results'));
  const first = id(home, 'RoundKey', 'home-channel', 'id'), last = id(home, 'RoundKey', 'home-lens', 'id');
  const pill = by(home, 'PagePill', 'Home').find(c => child(dock, c));
  const options = id(home, 'HomeKey', 'home-options', 'id');
  const [leftNode, middleNode, rightNode] = directChildren(dock);
  const roundInset = (dp(home, 'dockTarget', 'width') - dp(home, 'dockFace', 'width')) / 2;
  expect(home, 'dock controls must stay left/center/right with matching visible gaps', directChildren(dock).length === 3 &&
    first?.node === leftNode && pill?.node === middleNode && last?.node === rightNode && [first,pill,last].every(c =>
      memberOf(propOf(c, 'smallDock'), 'layout', 'smallDock')) && isStyle(dock, 'dockRow') &&
    strStyle(home, 'dockRow', 'flexDirection', 'row') && strStyle(home, 'dockRow', 'flexWrap', 'nowrap') &&
    strStyle(home, 'dockRow', 'direction', 'ltr') && roundInset === 4 && dp(home, 'dockRow', 'columnGap') === roundInset &&
    !!findNode(propOf(dock, 'style'), n => memberOf(effectiveProperties(n).get('columnGap'), 'layout', 'dockGap')) &&
    isStyle(options, 'pillHit') && dp(home, 'pillHit', 'flex') === 1 && !style(home, 'pillHit', 'paddingHorizontal'));
  const input = id(home, 'View', 'home-input-actions'), submit = id(home, 'View', 'home-submit-actions');
  const book = id(home, 'RoundKey', 'home-inspiration', 'id'), run = id(home, 'GenerateActionKey', 'home-run');
  const tail = directChildren(submit).slice(-2);
  const commands = id(home, 'RoundKey', 'home-commands', 'id');
  const commandSlot = (parent, inverted) => directChildren(parent).some(n => types.isLogicalExpression(n, {operator:'&&'}) &&
    ident(n.right, 'promptCommands') && (inverted ? types.isUnaryExpression(n.left, {operator:'!'}) &&
      memberOf(n.left.argument, 'layout', 'commandWithSubmit') : memberOf(n.left, 'layout', 'commandWithSubmit')));
  expect(home, 'generation must remain the rightmost paired action, including narrow layouts', child(writer, zone) &&
    directChildren(zone)[0] === input?.node && directChildren(zone)[1] === submit?.node &&
    tail[0] === book?.node && tail[1] === run?.node && namedBinding(rowRoot, 'promptCommands') === commands?.node &&
    commandSlot(input, true) && commandSlot(submit, false) && callIn(propOf(commands, 'onPress'), 'setCommandsOpen', n => yes(n.arguments[0])) &&
    falseProp(run, 'floating') && ['width','minWidth'].every(key => !!findNode(propOf(run, 'style'), n =>
      memberOf(effectiveProperties(n).get(key), 'layout', 'runWidth'))) && isStyle(zone, 'toolbar') && isStyle(zone, 'stackedToolbar') &&
    strStyle(home, 'toolbar', 'flexDirection', 'row') && strStyle(home, 'toolbar', 'flexWrap', 'nowrap') &&
    strStyle(home, 'stackedToolbar', 'flexDirection', 'column') && isStyle(submit, 'submitGroup') && isStyle(submit, 'stackedSubmit') &&
    strStyle(home, 'submitGroup', 'marginLeft', 'auto') && strStyle(home, 'stackedSubmit', 'alignSelf', 'flex-end') &&
    (dp(home, 'keyTarget', 'width') - dp(home, 'roundKey', 'width')) / 2 === 4 &&
    isStyle(run, 'runTarget') && dp(home, 'runTarget', 'marginLeft') === 4 && !propOf(run, 'icon'));
  const acrylic = by(home, 'Acrylic', 'HomeShadow')[0];
  expect(home, 'compact dock shadow must be lifted without lifting the writing pane', ident(propOf(acrylic, 'lifted'), 'compact'));

  const results = ui('Results'), resultsFn = fn(results, 'Results');
  const gallery = id(results, 'FlatList', 'results-works-scroll');
  const workTile = by(results, 'WorkTile', 'Results').find(c => within(c.node, propOf(gallery, 'renderItem')));
  const openWork = namedBinding(resultsFn, 'openWork');
  const useAlbum = fn(results, 'useResultAlbum');
  const albumPublish = (node, key) => callIn(node, 'publish', c => memberOf(c.callee, 'store', 'publish') && ident(c.arguments[0], key));
  expect(results, 'a tapped work must open the same live, filtered sequence used by the Works grid',
    ident(propOf(gallery, 'data'), 'items') && argIs(namedBinding(resultsFn, 'album'), 'useResultAlbum', 'items') &&
    callIn(namedBinding(resultsFn, 'items'), 'filter') && callIn(propOf(workTile, 'onPress'), 'onPressPhoto', n =>
      memberOf(n.arguments[0], 'item', 'id') && ident(n.arguments[1], 'openWork')) &&
    findNode(openWork, n => types.isIfStatement(n) && callIn(n.test, 'getSnapshot', c => memberOf(c.callee, 'album', 'getSnapshot')) &&
      callIn(n.test, 'some', k => !!findNode(k.arguments[0], m => types.isBinaryExpression(m, {operator:'==='}) &&
        memberOf(m.left, 'entry', 'item') && ident(m.right, 'item'))) &&
      callIn(n.consequent, 'onView', c => ident(c.arguments[0], 'item') && ident(c.arguments[1], 'album'))) &&
    callIn(useAlbum, 'useLayoutEffect', c => !!albumPublish(c.arguments[0], 'items')) &&
    callIn(useAlbum, 'useLayoutEffect', c => !!albumPublish(c.arguments[0], 'EMPTY')) &&
    callIn(useAlbum, 'forEach', c => memberOf(c.callee, 'listeners', 'forEach') && !!callIn(c.arguments[0], 'listener')));

  const studioFn = fn(studio, 'Studio'), pending = by(studio, 'PendingPanel', 'Studio')[0];
  const showViewer = namedBinding(studioFn, 'showViewer'), resultsMount = by(studio, 'Results', 'Studio')[0];
  const viewerMount = by(studio, 'Viewer', 'Studio')[0];
  expect(studio, 'only the Works route must pass its album through to the original-image viewer',
    callIn(propOf(resultsMount, 'onView'), 'showViewer', n => memberOf(n.arguments[0], 'item', 'media') && ident(n.arguments[1], 'item') &&
      types.isBooleanLiteral(n.arguments[2], {value:false}) && types.isNullLiteral(n.arguments[3]) && ident(n.arguments[4], 'album')) &&
    callIn(showViewer, 'open', n => str(n.arguments[0], 'viewer') && ident(effectiveProperties(n.arguments[1]).get('album'), 'album') &&
      ident(effectiveProperties(n.arguments[1]).get('item'), 'item')) &&
    memberOf(propOf(viewerMount, 'album'), 'route', 'album') && memberOf(propOf(viewerMount, 'item'), 'route', 'item') &&
    ident(propOf(viewerMount, 'onEdit'), 'editItem') && ident(propOf(viewerMount, 'onClose'), 'back'));
  const viewer = ui('Viewer'), viewerFn = fn(viewer, 'Viewer'), viewerBody = fn(viewer, 'ViewerBody');
  const body = by(viewer, 'ViewerBody', 'Viewer')[0];
  const step = namedBinding(viewerFn, 'step'), isCurrent = namedBinding(viewerFn, 'isCurrent');
  const neighbor = namedBinding(modules.get(viewer)?.factory.arguments[0], 'neighbor');
  const guards = (tree, names) => names.every(name => !!findNode(tree, n => ident(n, name)));
  const albumMember = (node, key) => !!findNode(node, n => memberOf(n, 'album', key) ||
    types.isOptionalMemberExpression(n) && ident(n.object, 'album') && memberName(n.property) === key);
  const memberNameIs = (node, key) => (types.isMemberExpression(node) || types.isOptionalMemberExpression(node)) &&
    !node.computed && memberName(node.property) === key;
  expect(viewer, 'the subscribed Works album must page within live bounds and remount only its current work',
    callIn(namedBinding(viewerFn, 'list'), 'useSyncExternalStore', c => albumMember(c.arguments[0], 'subscribe') && albumMember(c.arguments[1], 'getSnapshot')) &&
    argIs(neighbor, 'albumIndex', 'list') && callIn(step, 'neighbor', c => callIn(c.arguments[0], 'getSnapshot', n => memberOf(n.callee, 'album', 'getSnapshot')) &&
      ident(c.arguments[1], 'selected') && ident(c.arguments[3], 'direction')) &&
    findNode(step, n => types.isIfStatement(n) && guards(n.test, ['workLock','activeId','selected','dialog']) && types.isReturnStatement(n.consequent)) &&
    findNode(step, n => types.isIfStatement(n) && types.isUnaryExpression(n.test, {operator:'!'}) && ident(n.test.argument, 'next') && types.isReturnStatement(n.consequent)) &&
    callIn(step, 'select', c => memberNameIs(c.arguments[0], 'id') && memberOf(c.arguments[0].object, 'next', 'item')) &&
    callIn(isCurrent, 'getSnapshot', n => memberOf(n.callee, 'album', 'getSnapshot')) && guards(isCurrent, ['entry','activeId','selected']) &&
    ['shownMedia','shownItem'].every(name => guards(namedBinding(viewerFn, name), ['entry','album'])) &&
    ident(propOf(body, 'media'), 'shownMedia') && ident(propOf(body, 'item'), 'shownItem') &&
    ident(propOf(body, 'navigation'), 'navigation') && ident(propOf(body, 'isCurrent'), 'isCurrent') &&
    callIn(body?.node, 'stringify', c => memberOf(c.callee, 'JSON', 'stringify') && guards(c.arguments[0], ['selected','shownMedia'])));
  const continueKey = id(viewer, 'GenerateActionKey', 'viewer-continue');
  // The fixture/source can use an expression-bodied arrow; Metro lowers it
  // to a FunctionExpression returning the same readiness conditional.
  const wrapper = namedBinding(viewerBody, 'originalAction'), guardedAction = namedBinding(viewerBody, 'called');
  const returnedExpression = node => {
    if (!types.isArrowFunctionExpression(node) && !types.isFunctionExpression(node)) return undefined;
    if (!types.isBlockStatement(node.body)) return node.body;
    return node.body.body.length === 1 && types.isReturnStatement(node.body.body[0]) ? node.body.body[0].argument : undefined;
  };
  const originalAction = returnedExpression(wrapper);
  expect(viewer, 'continue must use the same generate face and only edit the currently loaded original',
    continueKey?.owner === 'ViewerBody' && falseProp(continueKey, 'floating') && yes(propOf(continueKey, 'wrapLabel')) &&
    str(propOf(continueKey, 'icon'), 'pen') && guards(propOf(continueKey, 'disabled'), ['busy','originalReady']) &&
    callIn(propOf(continueKey, 'onPress'), 'originalAction', c => {
      const edit = returnedExpression(c.arguments[1]);
      return str(c.arguments[0], 'use') && types.isCallExpression(edit) && ident(edit.callee, 'onEdit') &&
        edit.arguments.length === 1 && ident(edit.arguments[0], 'item');
    }) &&
    types.isConditionalExpression(originalAction) && ident(originalAction.test, 'originalReady') && ident(originalAction.alternate, 'undefined') &&
    (types.isArrowFunctionExpression(originalAction.consequent) || types.isFunctionExpression(originalAction.consequent)) &&
    findNode(originalAction.consequent, n => {
      const invoke = n.consequent?.argument;
      return types.isIfStatement(n) && memberOf(n.test, 'originalReadyRef', 'current') && !n.alternate &&
        types.isReturnStatement(n.consequent) && types.isCallExpression(invoke) && !invoke.arguments.length &&
        types.isCallExpression(invoke.callee) && ident(invoke.callee.callee, 'called') &&
        invoke.callee.arguments.length === 3 && ['name','fn','ok'].every((arg,i) => ident(invoke.callee.arguments[i], arg));
    }) &&
    findNode(guardedAction, n => types.isIfStatement(n) && guards(n.test, ['alive','workLock']) && callIn(n.test, 'isCurrent') && types.isReturnStatement(n.consequent)));
  const zoom = by(viewer, 'ZoomPhoto', 'ViewerBody').find(c => str(propOf(c, 'buttonTestID'), 'viewer-zoom'));
  const swipeProp = propOf(zoom, 'onPageSwipe'), localStep = namedBinding(viewerBody, 'step');
  expect(viewer, 'only the live Works album can step, never the annotation surface or a stale body',
    types.isConditionalExpression(swipeProp) && guards(swipeProp.test, ['controls','busy']) &&
    ident(swipeProp.consequent, 'step') && ident(swipeProp.alternate, 'undefined') &&
    by(viewer, 'AnnotationImage', 'ViewerBody').some(c => !propOf(c, 'onPageSwipe')) &&
    findNode(localStep, n => types.isIfStatement(n) && memberOf(findNode(n.test, k => memberOf(k, 'alive', 'current')), 'alive', 'current') &&
      callIn(n.test, 'isCurrent') && callIn(n.test, 'active') && callIn(n.consequent, 'step', c => ident(c.arguments[0], 'direction'))));
  const zoomFile = ui('ZoomPhoto'), photo = fn(zoomFile, 'Photo'), zoomTouch = id(zoomFile, 'View', 'zoom-photo-touch');
  const begin = namedBinding(photo, 'begin'), rebase = namedBinding(photo, 'rebase'), releaseSwipe = namedBinding(photo, 'release');
  const swipeCall = callIn(releaseSwipe, 'onPageSwipe', c => {
    const direction = c.arguments[0];
    return types.isConditionalExpression(direction) && types.isBinaryExpression(direction.test, {operator:'<'}) &&
      memberOf(direction.test.left, 'g', 'dx') && types.isNumericLiteral(direction.test.right, {value:0}) &&
      types.isNumericLiteral(direction.consequent, {value:1}) && types.isUnaryExpression(direction.alternate, {operator:'-'}) &&
      types.isNumericLiteral(direction.alternate.argument, {value:1});
  });
  const assignment = (tree, object, key, value) => findNode(tree, n => types.isAssignmentExpression(n, {operator:'='}) &&
    memberOf(n.left, object, key) && value(n.right));
  const sameNumber = (n, value) => types.isNumericLiteral(n, {value});
  const compares = (node, object, key, operator, value) => findNode(node, n => types.isBinaryExpression(n, {operator}) &&
    memberOf(n.left, object, key) && value(n.right));
  const releaseGate = findNode(releaseSwipe, n => types.isIfStatement(n) && within(swipeCall, n.consequent) &&
    compares(n.test, 'g', 'axis', '!==', x => str(x, 'blocked')) && guards(n.test, ['onPageSwipe','MIN']) &&
    findNode(n.test, x => types.isBinaryExpression(x, {operator:'==='}) && memberNameIs(x.left, 'scale') && ident(x.right, 'MIN')));
  expect(zoomFile, 'one unzoomed horizontal gesture may page on release without replacing pinch or pan',
    ident(propOf(zoomTouch, 'onResponderGrant'), 'begin') && ident(propOf(zoomTouch, 'onResponderMove'), 'move') &&
    ident(propOf(zoomTouch, 'onResponderRelease'), 'release') && ident(propOf(zoomTouch, 'onResponderStart'), 'adjustTouches') &&
    ident(propOf(zoomTouch, 'onResponderEnd'), 'adjustTouches') &&
    findNode(begin, n => types.isConditionalExpression(n) && str(n.consequent, 'pending') && str(n.alternate, 'blocked') &&
      compares(n.test, 'touches', 'length', '===', x => sameNumber(x, 1)) && compares(n.test, 'start', 'scale', '===', x => ident(x, 'MIN')) && guards(n.test, ['onPageSwipe'])) &&
    assignment(rebase, 'g', 'axis', x => str(x, 'blocked')) && argIs(namedBinding(photo, 'move'), 'rebase', 'g') &&
    callIn(namedBinding(photo, 'move'), 'spread') && callIn(namedBinding(photo, 'move'), 'bounded') &&
    releaseGate && assignment(releaseSwipe, 'session', 'current', x => types.isNullLiteral(x)) &&
    findNode(releaseSwipe, n => types.isIfStatement(n) && within(swipeCall, n.consequent) &&
      compares(n.test, 'g', 'axis', '===', x => str(x, 'horizontal')) && callIn(n.test, 'swipeDistance') &&
      findNode(n.test, x => types.isBinaryExpression(x, {operator:'*'}) && sameNumber(x.left, 1.4)) &&
      assignment(n.consequent, 'lastTap', 'current', x => sameNumber(x, 0)) &&
      n.consequent.body.some(x => types.isReturnStatement(x) && x.start > swipeCall.end)));
  const abandon = findNode(studioFn, n => types.isFunctionDeclaration(n) && ident(n.id, '_forget')) ||
    findNode(studioFn, n => types.isFunctionDeclaration(n) && ident(n.id, 'forget'));
  const forget = callIn(abandon, 'forgetJob', n => memberOf(n.callee, 'api', 'forgetJob') && ident(n.arguments[0], 'id'));
  const confirmGate = findNode(abandon, n => types.isIfStatement(n) && types.isReturnStatement(n.consequent) &&
    types.isUnaryExpression(n.test, {operator:'!'}) && (types.isAwaitExpression(n.test.argument) || types.isYieldExpression(n.test.argument)) &&
    callIn(n.test.argument, 'confirm', c => yes(c.arguments[3])));
  const dialogBinding = namedBinding(studioFn, 'dialog'), dialogMount = by(studio, 'AppDialog', 'Studio')[0];
  const show = callIn(namedBinding(studioFn, 'confirm'), 'show', n => memberOf(n.callee, 'scope', 'show') &&
    ident(effectiveProperties(n.arguments[0]).get('destructive'), 'destructive'));
  expect(studio, 'abandonment must await a destructive dialog before removing a current job',
    callIn(propOf(pending, 'onForget'), 'forget', c => memberOf(c.arguments[0], 'selected', 'id')) && confirmGate && forget &&
    confirmGate.end < forget.start && callIn(abandon, 'liveJob', c => ident(c.arguments[0], 'latest') && c.start < forget.start) &&
    callIn(dialogBinding, 'useAppDialog') && ident(propOf(dialogMount, 'dialog'), 'dialog') && show);
  const appDialog = ui('AppDialog'), shell = id(appDialog, 'GoSheet', 'app-dialog');
  const content = by(appDialog, 'DialogContent', 'AppDialog')[0];
  const cancel = id(appDialog, 'DialogActionKey', 'app-dialog-cancel');
  const accept = id(appDialog, 'DialogActionKey', 'app-dialog-confirm');
  const settle = (node, value) => callIn(node, 'settle', n => memberOf(n.callee, 'dialog', 'settle') &&
    ident(n.arguments[0], 'entry') && types.isBooleanLiteral(n.arguments[1], {value}));
  const uiFrame = by(appDialog, 'DialogFrame', 'DialogContent')[0];
  const loraFrame = by(commandFile, 'DialogFrame', 'PromptCommandSheet')[0];
  const loraShell = id(commandFile, 'GoSheet', 'command-style-delete-confirmation');
  const loraCancel = id(commandFile, 'DialogActionKey', 'command-delete-cancel');
  const loraAccept = id(commandFile, 'DialogActionKey', 'command-delete-confirm');
  const frameProps = (surface, frame, left, right) => yes(propOf(surface, 'dialog')) && ident(propOf(surface, 'ink'), 'ink') &&
    nameIs(effectiveProperties(propOf(surface, 'primitives')).get('Frost'), 'Frost') &&
    within(left?.node, propOf(frame, 'actions')) && within(right?.node, propOf(frame, 'actions'));
  const frameScroll = by(appDialog, 'ScrollView', 'DialogFrame')[0];
  expect(appDialog, 'A dialog must retain separate cancel and affirmative actions through shared keys',
    frameProps(shell, uiFrame, cancel, accept) && frameProps(loraShell, loraFrame, loraCancel, loraAccept) && child(loraShell, loraFrame) &&
    by(appDialog, 'View', 'DialogFrame').some(c => child(frameScroll, c) && ident(propOf(c, 'children'), 'actions')) &&
    child(shell, content) && ident(propOf(shell, 'onClose'), 'cancel') && settle(namedBinding(fn(appDialog, 'AppDialog'), 'cancel'), false) &&
    settle(propOf(content, 'confirm'), true) && ident(propOf(cancel, 'onPress'), 'cancel') && ident(propOf(accept, 'onPress'), 'confirm') &&
    yes(propOf(accept, 'primary')) && ident(propOf(accept, 'destructive'), 'destructive') && !propOf(cancel, 'primary') &&
    yes(propOf(loraAccept, 'primary')) && yes(propOf(loraAccept, 'destructive')) && !propOf(loraCancel, 'primary'));
  const key = actionControl(controls, 'ActionKey', 'DialogActionKey'), role = propOf(key, 'dialogRole');
  const face = actionControl(controls, 'View', 'ActionKey');
  const surface = findNode(propOf(face, 'style'), n => types.isObjectExpression(n) && effectiveProperties(n).has('backgroundColor'));
  const bg = effectiveProperties(surface).get('backgroundColor');
  const color = namedBinding(fn(actionFile, 'ActionKey'), 'color');
  const roleColor = (tree, name, token) => findNode(tree, n => types.isConditionalExpression(n) &&
    types.isBinaryExpression(n.test, {operator:'==='}) && ident(n.test.left, 'dialogRole') && str(n.test.right, name) &&
    !!findNode(n.consequent, value => memberOf(value, 't', token)));
  expect(actionFile, 'dialog keys must share the acrylic face, semantic teal and guarded destructive treatment', key &&
    ident(propOf(key, 'label'), 'label') && ident(propOf(key, 'text'), 'label') && yes(propOf(key, 'wrapLabel')) &&
    ident(propOf(key, 'danger'), 'destructive') && !propOf(key, 'floating') && types.isConditionalExpression(role) &&
    ident(role.test, 'primary') && str(role.consequent, 'primary') && str(role.alternate, 'neutral') &&
    roleColor(bg, 'primary', 'accent') && roleColor(bg, 'neutral', 'panel') && roleColor(color, 'primary', 'primaryInk') &&
    roleColor(color, 'neutral', 'ink') && types.isConditionalExpression(bg) && ident(bg.test, 'danger') &&
    findNode(bg.consequent, n => memberOf(n, 't', 'red')) &&
    callIn(namedBinding(fn(actionFile, 'ActionKey'), 'active'), 'useGoSheetActionGuard') &&
    callIn(propOf(actionControl(controls, 'Pressable', 'ActionKey'), 'onPress'), 'active'));

  const libraryCard = library('CardFavorite'), heart = fn(libraryCard, 'Heart'), favorite = fn(libraryCard, 'CardFavorite');
  const images = by(libraryCard, 'Image', 'Heart');
  const fill = images.find(c => types.isConditionalExpression(propOf(c, 'source')));
  const fillSource = propOf(fill, 'source');
  const heartMount = by(libraryCard, 'Heart', 'CardFavorite')[0];
  const tap = by(libraryCard, 'Pressable', 'CardFavorite').find(c => str(propOf(c, 'accessibilityRole'), 'togglebutton'));
  const png = (expr, name) => {
    const dependency = expr?.arguments?.[0], map = modules.get(libraryCard)?.factory.arguments[2];
    const slot = dependency?.property, index = slot?.value;
    if (!types.isCallExpression(expr) || !ident(expr.callee, '_$$_REQUIRE') ||
        !types.isMemberExpression(dependency, {computed:true}) || !ident(dependency.object, '_dependencyMap') ||
        !types.isNumericLiteral(slot) || !types.isArrayExpression(map) || !types.isNumericLiteral(map.elements[index])) return false;
    const factory = factories.get(map.elements[index].value)?.arguments[0];
    return !!callIn(factory, 'registerAsset', call => {
      const asset = effectiveProperties(call.arguments[0]);
      const scales = asset.get('scales');
      return str(asset.get('name'), `heart-${name}`) && str(asset.get('httpServerLocation'), '/assets/src/library') &&
        str(asset.get('type'), 'png') && yes(asset.get('__packager_asset')) &&
        ['width','height'].every(key => types.isNumericLiteral(asset.get(key), {value:24})) &&
        types.isArrayExpression(scales) && scales.elements.length === 4 &&
        scales.elements.every((n,i) => types.isNumericLiteral(n, {value:i+1}));
    });
  };
  const edge = images.find(c => png(propOf(c, 'source'), 'edge'));
  expect(libraryCard, 'Heart must render outline, photo edge and selected fill from packaged masks', fillSource &&
    ident(fillSource.test, 'filled') && png(fillSource.consequent, 'fill') && png(fillSource.alternate, 'outline') &&
    findNode(heart, n => types.isLogicalExpression(n, {operator:'&&'}) &&
      ident(n.left, 'onPhoto') && n.right === edge?.node) && ident(propOf(heartMount, 'filled'), 'saved') &&
    ident(propOf(heartMount, 'onPhoto'), 'shown') && ident(propOf(tap, 'onPress'), 'press') && within(heartMount?.node, propOf(tap, 'children')) &&
    argIs(favorite, 'onFavorite', 'item') && !callIn(favorite, 'wheelDetent'));

  const lens = ui('LensPanel'), wheel = fn(lens, 'Wheel');
  const scrollWheel = by(lens, 'ScrollView', 'Wheel').find(c => types.isTemplateLiteral(propOf(c, 'testID')) &&
    propOf(c, 'testID').quasis[0]?.value.cooked === 'lens-wheel-');
  const follow = namedBinding(wheel, 'follow');
  const choose = namedBinding(wheel, 'choose');
  expect(lens, 'wheel detent must follow actual native scroll, release and momentum row crossings', scrollWheel &&
    Object.entries({onScroll:'scroll',onScrollEndDrag:'release',onMomentumScrollBegin:'momentum',onMomentumScrollEnd:'settle'}).every(([prop, phase]) =>
      callIn(propOf(scrollWheel, prop), 'follow', c => str(c.arguments[1], phase))) &&
    findNode(propOf(scrollWheel, 'onScrollBeginDrag'), n => str(effectiveProperties(n).get('phase'), 'drag')) &&
    callIn(follow, 'live') && argIs(follow, 'choose', 'i') && callIn(follow, 'lensWheelIndex') &&
    callIn(choose, 'onPick', c => ident(c.arguments[1], 'changed')));
  const lensPanel = fn(lens, 'LensPanel'), patch = namedBinding(lensPanel, 'patch'), wrap = by(lens, 'Wheel', 'LensPanel')[0];
  const gap = scalar(modules.get(lens)?.bindings.get('DETENT_INTERVAL'), modules.get(lens), modules);
  expect(lens, 'shared cadence gates audio pulses without gating updates or ignoring mute', gap === 60 && positiveReturn(patch) &&
    callIn(propOf(wrap, 'onPick'), 'patch', c => ident(c.arguments[0], 'key') && ident(c.arguments[2], 'changed')) &&
    findNode(patch, n => types.isIfStatement(n) && ident(n.test, 'changed') && callIn(n.consequent, 'wheelDetent', c =>
      ident(c.arguments[0], 'key') && ident(c.arguments[1], 'wheelSoundEnabled')) &&
      findNode(n.consequent, cmp => types.isBinaryExpression(cmp, {operator:'>='}) && ident(cmp.right, 'DETENT_INTERVAL'))) &&
    argIs(lensPanel, 'prepareWheelFeedback', 'wheelSoundEnabled') &&
    callIn(lensPanel, 'useEffect', c => !!findNode(c.arguments[0], n => nameIs(n, 'releaseWheelFeedback'))));
  const bridge = ui('wheelFeedback');
  const muteArg = n => types.isBinaryExpression(n, {operator:'!=='}) && ident(n.left, 'soundEnabled') && types.isBooleanLiteral(n.right, {value:false});
  expect(bridge, 'wheel audio must reach the Android native bridge with its mute bit',
    callIn(fn(bridge, 'prepareWheelFeedback'), 'prepareWithSound', c => muteArg(c.arguments[0])) &&
    callIn(fn(bridge, 'wheelDetent'), 'detentFromWheel', c => muteArg(c.arguments[1])) &&
    callIn(fn(bridge, 'releaseWheelFeedback'), 'release'));
  return count;
}

function verify(root, bundleFile, mapFile, versionCode) {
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
  for (const file of [...new Set([...requiredSources, ...(versionCode >= 17 ? preview16Files : []), ...(versionCode >= 18 ? preview17Files : [])])]) {
    if (!seen.has(file)) throw Error(`Missing application source in Metro graph: ${file}`);
  }

  const js = fs.readFileSync(bundleFile, 'utf8');
  const ast = parseSync(js, { configFile: false, babelrc: false, sourceType: 'script' });
  const mapping = new SourceMapConsumer(map);
  const sourceAt = node => {
    const source = mapping.originalPositionFor(node.loc.start).source;
    return source ? localPath(source) : null;
  };
  const markerKey = (file, prop, value) => `${file}:${prop}=${value}`;
  const expected = new Map(interactions.flatMap(([file, prop, values]) => values.map(value => {
    const migrated = prop === 'id' && (versionCode >= 17 && file === ui('Home') && value === 'home-run' ||
      versionCode >= 18 && file === ui('AppDialog'));
    const effectiveProp = migrated ? 'testID' : prop;
    return [markerKey(file, effectiveProp, value), {file, prop:effectiveProp, value}];
  })));
  const markerValues = new Set([...expected.values()].map(({value}) => value));
  const executableModules = new Set([...(versionCode >= 17 ? [ui('Home'), ...preview16Files] : []),
    ...(versionCode >= 18 ? preview17Files : [])]);
  const releaseFiles = new Set([ui('Studio'), ui('Home'), ui('Results'), ui('ResultWorkActions'), ui('GoHub'), ui('SettingsPanel'),
    library('InspirationPage'), library('LibraryPanel'), library('LibraryViews'), ...executableModules]);
  const releaseCalls = new Set(['removeWorks', 'json', 'option', 'onDeleteWorks', 'submitConfirmed']);
  const controls = [], calls = [], modules = new Map(), factories = new Map();
  let mountedDialog = false;
  for (const statement of ast.program.body) {
    if (!types.isExpressionStatement(statement) || !types.isCallExpression(statement.expression)) continue;
    const factory = statement.expression;
    const fn = factory.arguments[0];
    if (!types.isIdentifier(factory.callee, {name: '__d'}) || !types.isFunctionExpression(fn)) continue;
    if (versionCode >= 18 && types.isNumericLiteral(factory.arguments[1])) {
      const id = factory.arguments[1].value;
      if (factories.has(id)) throw Error(`Ambiguous Metro executable module ID: ${id}`);
      factories.set(id, factory);
    }
    const constants = new Map(), styles = new Map(), bindings = new Map(), functions = new Map();
    for (const declaration of fn.body.body) {
      if (versionCode >= 17 && types.isFunctionDeclaration(declaration) && declaration.id) functions.set(declaration.id.name, declaration);
      if (!types.isVariableDeclaration(declaration)) continue;
      for (const {id, init} of declaration.declarations) {
        if (!types.isIdentifier(id)) continue;
        if (versionCode >= 17) bindings.set(id.name, init);
        if (types.isNumericLiteral(init)) constants.set(id.name, init);
        if (types.isCallExpression(init) && types.isMemberExpression(init.callee) && memberName(init.callee.property) === 'create' &&
            componentName(init.callee.object) === 'StyleSheet') styles.set(id.name, init.arguments[0]);
      }
    }
    const module = {factory, constants, styles, bindings, functions};
    const register = file => {
      if (!executableModules.has(file)) return;
      if (modules.has(file) && modules.get(file).factory !== factory) throw Error(`Ambiguous Metro executable factory: ${file}`);
      modules.set(file, module);
    };
    // This bridge is executable but intentionally has no JSX to attribute it.
    if (versionCode >= 18) for (const name of ['prepareWheelFeedback','wheelDetent','releaseWheelFeedback']) {
      const declaration = functions.get(name);
      if (declaration && ([declaration, declaration.id, ...declaration.body.body].some(n => sourceAt(n) === ui('wheelFeedback')))) {
        register(ui('wheelFeedback'));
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
      if (releaseFiles.has(file)) {
        register(file);
        const owner = [...functions].find(([, fn]) => within(node, fn))?.[0];
        controls.push({file, factory, node, component, props, constants, styles, owner});
      }
      if (props.has('dialog') && component === 'AppDialog' && file === ui('Studio')) mountedDialog = true;
      for (const [prop, val] of props) {
        if (!types.isStringLiteral(val) || !markerValues.has(val.value)) continue;
        expected.delete(markerKey(sourceAt(val), prop, val.value));
      }
    });
  }
  for (const {file, prop, value} of expected.values()) throw Error(`Stale executable Metro factory: missing ${prop}=${value} in ${file}`);
  if (!mountedDialog) throw Error(`Stale executable Metro factory: missing AppDialog mount in ${ui('Studio')}`);
  const releaseChecks = checkPreview14(controls, calls, versionCode, modules);
  const preview16Checks = versionCode >= 17 ? checkPreview16(controls, modules, versionCode) : undefined;
  const preview17Checks = versionCode >= 18 ? checkPreview17(controls, modules, factories) : undefined;
  return {sourceModules: seen.size, interactionMarkers: 1 + releaseChecks + (preview16Checks ?? 0) + (preview17Checks ?? 0) +
    interactions.reduce((n, [, , values]) => n + values.length, 0), ...(preview16Checks === undefined ? {} : {preview16Checks}),
    ...(preview17Checks === undefined ? {} : {preview17Checks})};
}
const CURRENT_PREVIEW_CODE = 19;
module.exports = function checkBundle(root, js, map, versionCode = CURRENT_PREVIEW_CODE, json = false) {
  if (!Number.isInteger(versionCode) || versionCode <= 0) throw Error('Expected a positive integer versionCode');
  const check = verify(root, js, map, versionCode);
  console.log(json ? JSON.stringify(check) : `Matched ${check.sourceModules} app sources and ${check.interactionMarkers} executable interaction markers`);
  return check;
};
if (require.main === module) {
  const [root, js, map, code = String(CURRENT_PREVIEW_CODE), json] = process.argv.slice(2);
  if (!root || !js || !map || !/^\d+$/.test(code) || (json !== undefined && json !== '--json')) {
    throw Error('Usage: node verify-bundle-sources.cjs <mobile root> <Metro JS> <Metro map> [versionCode] [--json]');
  }
  module.exports(path.resolve(root), js, map, Number(code), json === '--json');
}
