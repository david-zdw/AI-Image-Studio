import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SourceMapGenerator } from 'source-map';
import verify from '../tools/verify-bundle-sources.cjs';

const ui = name => `src/ui/${name}.js`;
const library = name => `src/library/${name}.js`;
const props = {
  [ui('Home')]: {id: 'home-options home-lens home-mention home-run home-channel home-inspiration', testID: 'home-dock-summary home-submit-actions'},
  [ui('HomeSides')]: {testID: 'home-channel-list'},
  [ui('HomeMentions')]: {testID: 'home-mention-suggestions'},
  [ui('Studio')]: {testID: 'home-channel-sheet home-inspiration-sheet'},
  [ui('GoSheet')]: {testID: 'go-sheet-host-overlay go-sheet-backdrop'},
  [ui('AppDialog')]: {testID: 'app-dialog app-dialog-title app-dialog-message', id: 'app-dialog-cancel app-dialog-confirm'},
  [ui('OutputPanel')]: {testID: 'output-sheet output-apply'},
  [ui('LensPanel')]: {testID: 'lens-preview-slot lens-controls lens-pinned-wheels lens-wheels lens-apply'},
  [ui('ResultTaskStrip')]: {testID: 'results-task-scroll results-task-veil results-task-strip results-task-feather'},
  [ui('Panels')]: {testID: 'pending-sheet pending-retrieve'},
  [ui('Results')]: {testID: 'results-works-scroll results-search-float results-search-count'},
  [ui('Viewer')]: {testID: 'viewer-info', buttonTestID: 'viewer-zoom'},
  [ui('ZoomPhoto')]: {testID: 'zoom-photo-touch'},
  [ui('SettingsPanel')]: {testID: 'settings-base-url settings-path settings-key settings-save settings-wheel-sound'},
  [library('InspirationPage')]: {testID: 'inspiration-filters inspiration-detail-photos inspiration-photo-viewer'},
  [library('LibraryPanel')]: {testID: 'library-filters library-detail-photos library-photo-viewer'},
};
const files = [...Object.keys(props), ...['useImeVisibility','LensPreview','wheelFeedback','GoSegmented','TabBar','GoHub','ResultWorkActions'].map(ui),
  ...['CaseGrid','CardFavorite','CaseStudy','dimensions','LibraryViews'].map(library), 'index.js','App.js','src/bridge/studio.js'];
const markerCount = 24 + Object.values(props).flatMap(group => Object.values(group).flatMap(ids => ids.split(' '))).length;
const form = (prop, id) => `jsxRuntime.jsx(Control, { ${prop}: ${JSON.stringify(id)} });`;
const release = {
  [ui('Studio')]: `(0, jsxRuntime.jsx)(load(dep[0]).AppDialog, { dialog });
    jsxRuntime.jsx(_Home.default, {onOpen:open,onMain:safeAction(prepare)});
    jsxRuntime.jsx(Sheet,{testID:"home-channel-sheet",children:jsxRuntime.jsx(ChannelPage,{})});
    jsxRuntime.jsx(Sheet,{testID:"home-inspiration-sheet",children:jsxRuntime.jsx(InspirationPage,{})});
    jsxRuntime.jsx(_Results.default,{onDeleteWorks:deleteWorks,onShareWork:api.shareImage,onCopyPrompt:api.copyText});
    function accept(snapshot){return api.submitConfirmed(snapshot);} function deleteWorks(ids){return api.removeWorks(ids);}`,
  [ui('Home')]: `var KEY_FACE=36,p=StyleSheet.create({run:{height:KEY_FACE},roundKey:{height:KEY_FACE}});
    jsxRuntime.jsx(RoundKey,{id:"home-channel",onPress:()=>openDestination('channel')});
    jsxRuntime.jsx(RoundKey,{id:"home-inspiration",onPress:()=>openDestination('inspiration')});
    jsxRuntime.jsx(HomeKey,{id:"home-run",faceStyle:[p.run],onPress:()=>onMain()});
    function RoundKey({id,onPress}){return jsxRuntime.jsx(HomeKey,{id,onPress,faceStyle:[p.roundKey]});}`,
  [ui('Results')]: `jsxRuntime.jsx(FlatList,{testID:"results-works-scroll",renderItem:({item})=>jsxRuntime.jsx(WorkTile,{item,multi,selected,onPress:()=>actions.onPressPhoto(item.id),onLongPress:canMenu?()=>actions.onLongPress(item.id):undefined})});
    jsxRuntime.jsx(WorkSelectionBar,{onCancel:actions.exitSelection,onDelete:()=>actions.requestDelete()});`,
  [ui('ResultWorkActions')]: `jsxRuntime.jsx(Sheet,{testID:"results-work-menu",onClose:dismissMenu,children:jsxRuntime.jsx(WorkMenu,{onDelete:()=>requestDelete(menu),onShare:()=>runMenuAction(menu,'share'),onCopy:()=>runMenuAction(menu,'copy'),onMulti:dismissMenu})});
    jsxRuntime.jsx(Action,{testID:"results-selection-delete",onPress:onDelete});
    jsxRuntime.jsx(AppDialog,{dialog});
    option('results-menu-delete','Delete','trash',true,onDelete);
    option('results-menu-share','Share','share',true,onShare);
    option('results-menu-copy-prompt','Copy','copy',true,onCopy);
    option('results-menu-multiselect','Select','check',true,onMulti);
    function requestDelete(ids){return c.onDeleteWorks(ids);}`,
  [ui('SettingsPanel')]: `jsxRuntime.jsx(Disclosure,{testID:"settings-profile-section",compact:true});
    function Disclosure({compact}){return jsxRuntime.jsx(HubRow,{compact});}`,
  [ui('GoHub')]: 'jsxRuntime.jsx(Text,{testID:compact?`${testID}-meta`:undefined,numberOfLines:compact?1:undefined,ellipsizeMode:"tail"});',
  [library('InspirationPage')]: `var s=StyleSheet.create({button:{width:36,height:36}});
    ${['filters','favorites','recommendations'].map(key => `jsxRuntime.jsx(HubTarget,{testID:"inspiration-${key}",face:[s.button],onPress:open});`).join(' ')}`,
  [library('LibraryPanel')]: `var layout=StyleSheet.create({fill:{flex:1}});
    var body=jsxRuntime.jsx(Shelf,{onSource:open});
    jsxRuntime.jsx(Modal,{testID:"library-modal",onRequestClose:close,children:jsxRuntime.jsx(View,{testID:"library-viewport",style:layout.fill,children:body})});`,
  [library('LibraryViews')]: 'jsxRuntime.jsx(ScrollView,{testID:"library-shelf-scroll",style:StyleSheet.absoluteFillObject});',
  'src/bridge/studio.js': `function removeWorks(ids){return json('removeWorks',JSON.stringify(ids));} function submitConfirmed(snapshot){return json('submitConfirmed',JSON.stringify(snapshot));}`,
};
const covered = new Set(['home-channel','home-inspiration','home-run','home-channel-sheet','home-inspiration-sheet','results-works-scroll','inspiration-filters']);
const executable = file => [...Object.entries(props[file] || {}).flatMap(([prop, ids]) =>
  ids.split(' ').filter(id => !covered.has(id)).map(id => form(prop, id))), release[file] || ''].join(' ').replace(/\n/g, ' ');

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-bundle-test-'));
  t.after(() => fs.rmSync(root, {recursive: true, force: true}));
  const js = path.join(root, 'bundle.js'), map = path.join(root, 'bundle.map');
  function write({names = files, body = executable, trailer = '', flat = false} = {}) {
    const sm = new SourceMapGenerator();
    const lines = names.map((file, i) => {
      const text = `// ${file} · 雾青\n`;
      fs.mkdirSync(path.dirname(path.join(root, file)), {recursive: true});
      fs.writeFileSync(path.join(root, file), text);
      sm.addMapping({generated:{line:i+1,column:0}, original:{line:1,column:0}, source:file});
      sm.setSourceContent(file, text);
      return `__d(function() { ${body(file)} }, ${i}, []);`;
    });
    fs.writeFileSync(js, lines.join('\n') + '\n' + trailer);
    const raw = sm.toJSON();
    fs.writeFileSync(map, JSON.stringify(flat ? raw : {version:3,sections:[{offset:{line:0,column:0},map:raw}]}));
  }
  write();
  return {root, js, write, run: () => verify(root, js, map)};
}

test('release gate matches UTF-8 application sources and real factories in indexed or flat maps', t => {
  const f = fixture(t);
  for (const flat of [false, true]) {
    f.write({flat});
    assert.deepEqual(f.run(), {sourceModules: files.length, interactionMarkers: markerCount});
  }
  fs.appendFileSync(path.join(f.root, ui('Home')), '// 横屏布局变更\n');
  assert.throws(f.run, /Metro source differs from working tree: src\/ui\/Home\.js/);
});

test('current source map cannot bless a stale executable parameter module or pinned lens', t => {
  const f = fixture(t);
  for (const [file, id] of [['OutputPanel','output-sheet'],['LensPanel','lens-pinned-wheels']]) {
    f.write({body: source => executable(source).replace(form('testID', id), `const bait = {testID:"${id}"};`)});
    assert.throws(f.run, new RegExp(`Stale executable Metro factory: missing testID=${id} in src/ui/${file}\\.js`));
  }
});

test('new Home, sheet, switch and dialog JSX must be mapped to their actual factories', t => {
  const f = fixture(t);
  for (const [file, prop, id] of [['Home','id','home-channel'],['Home','id','home-inspiration'],['Home','testID','home-submit-actions'],
    ['Studio','testID','home-channel-sheet'],['Studio','testID','home-inspiration-sheet'],['SettingsPanel','testID','settings-wheel-sound'],
    ['AppDialog','testID','app-dialog']]) {
    const control = form(prop, id);
    const literal = new RegExp(`\\b${prop}:\\s*"${id}"`);
    f.write({body: source => executable(source).replace(literal,`${prop}:"wrong"`) + (source === ui('Results') ? ` ${control}` : ''), trailer:control});
    assert.throws(f.run, new RegExp(`missing ${prop}=${id} in src/ui/${file}\\.js`));
  }
  f.write({body: source => executable(source).replace('load(dep[0]).AppDialog','LegacyAlert')});
  assert.throws(f.run, /missing AppDialog mount in src\/ui\/Studio\.js/);
});

test('Metro prop merging proves only effective top-level JSX properties', t => {
  const f = fixture(t), id = 'home-channel-list', literal = '{testID:"home-channel-list"}';
  const withProps = props => f.write({body: source => executable(source).replace(form('testID', id), `jsxRuntime.jsx(Control, ${props});`)});
  withProps(`Object.assign({}, pan.panHandlers, ${literal}, {children:child})`);
  assert.deepEqual(f.run(), {sourceModules: files.length, interactionMarkers: markerCount});
  for (const bait of [`Object.assign(${literal}, {testID:other})`, `Object.assign(${literal}, pan.panHandlers)`,
    `Object.assign({}, {child:${literal}})`, `Other.assign({}, ${literal})`, `Object.assign(destination, ${literal})`]) {
    withProps(bait);
    assert.throws(f.run, /missing testID=home-channel-list in src\/ui\/HomeSides\.js/);
  }
});

test('matching sources and unchanged IDs do not bless broken 0.14 behavior', t => {
  const f = fixture(t);
  for (const [file, before, after, error] of [
    [ui('Studio'), '_Home.default', 'Empty', /missing direct Home mount/],
    [ui('Studio'), 'api.submitConfirmed(snapshot)', 'api.enqueueWaiting(snapshot)', /missing single native handoff/],
    ['src/bridge/studio.js', "json('submitConfirmed',JSON.stringify(snapshot))", "json('enqueueWaiting',JSON.stringify(snapshot))", /missing single native handoff/],
    [ui('Studio'), 'children:jsxRuntime.jsx(ChannelPage,{})', 'children:null', /missing home-channel-sheet content mount/],
    [ui('Home'), "openDestination('inspiration')", "openDestination('channel')", /missing home-inspiration destination action/],
    [ui('Home'), 'run:{height:KEY_FACE}', 'run:{height:48}', /generate and book must have the same visible height/],
    [library('InspirationPage'), 'width:36,height:36', 'width:48,height:48', /must wire a 36dp action face/],
    [library('LibraryViews'), 'style:StyleSheet.absoluteFillObject', 'style:StyleSheet.absoluteFillObject,scrollEnabled:false', /missing scrollable vertical library-shelf-scroll/],
    [library('LibraryPanel'), 'style:layout.fill', 'style:layout.unbounded', /missing interactive Shelf or bounded library Modal viewport/],
    [ui('Results'), 'actions.onLongPress(item.id)', 'undefined', /missing WorkTile long-press/],
    [ui('Results'), 'actions.requestDelete()', 'undefined', /missing mounted selection bar/],
    [ui('ResultWorkActions'), "runMenuAction(menu,'copy')", "runMenuAction(menu,'share')", /missing mounted work menu/],
    [ui('ResultWorkActions'), "'share',true,onShare", "'share',true,onCopy", /missing work menu option wired to onShare/],
    ['src/bridge/studio.js', "json('removeWorks',JSON.stringify(ids))", "json('removeWorks','[]')", /missing Results delete, share or copy bridge/],
    [ui('SettingsPanel'), 'compact:true', 'compact:false', /missing compact setting/],
    [ui('GoHub'), 'numberOfLines:compact?1', 'numberOfLines:compact?2', /single ellipsized line/],
  ]) {
    assert.ok(executable(file).includes(before), `fixture must contain ${before}`);
    f.write({body: source => source === file ? executable(source).replace(before, after) : executable(source)});
    assert.throws(f.run, error, file);
  }
});

test('obsolete pager source, handlers, gestures and gallery markers cannot ship', t => {
  const f = fixture(t);
  for (const name of ['HomePager','CreationPager']) {
    f.write({names:[...files, ui(name)]});
    assert.throws(f.run, new RegExp(`Obsolete application source in Metro graph: src/ui/${name}\\.js`));
  }
  f.write({body: source => executable(source).replace('_Home.default','CreationPager')});
  assert.throws(f.run, /Obsolete executable Metro interaction: CreationPager/);
  for (const id of ['HomePager','home-pager','home-pager-track','showInspiration','showChannels','home-gesture-region','home-swipe-hint',
    'home-page-inspiration','home-side-gesture-channel','home-side-return-inspiration','home-drawer-channel','results-latest']) {
    f.write({body: source => executable(source) + (source === ui('HomeSides') ? ` ${form('testID', 'home-channel-provider-agnes')} ${form('testID', id)}` : '')});
    assert.throws(f.run, new RegExp(`Obsolete executable Metro interaction: ${id}`));
  }
});

test('an incomplete application graph is rejected even when the executable markers match', t => {
  const f = fixture(t);
  f.write({names:files.filter(file => file !== library('CardFavorite'))});
  assert.throws(f.run, /Missing application source in Metro graph: src\/library\/CardFavorite\.js/);
});
