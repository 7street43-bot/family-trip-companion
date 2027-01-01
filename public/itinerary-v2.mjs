import {newFlex,legacyNotesFlex,existingFlex,renderFlex,flexInput,flexAction,persistFlex,bindFlexDrag} from './trip-flex-ui.mjs';
import {addSavedPlace} from './trip-flex-core.mjs';
import {markTripDirty,syncLabel,retryTripSync} from './trip-flex-sync.mjs';
import {journalStopLine,journalIntroUrl,journalEntityIntro} from './journal-reader-core.mjs';
import {makeSimpleDraft,visitStatus,isVisitDate,stopForStorage} from './mobile-simple-plan.mjs';
import {
  createTrip,
  withCandidates,
  moveStop,
  removeStop,
  splitTrips,
  formatDateLabel,
  isV2Trip
} from './itinerary-v2-core.mjs';
import {
  normalizePlannerInput,
  candidateFromEntity,
  candidateFromExternal,
  candidateFromCustom,
  candidateFromStop,
  mergeCandidatePool,
  toggleSelectionOrder,
  selectedCandidates,
  queryDisplay
} from './itinerary-candidates-core.mjs';

const root = document.getElementById('app');
const nav = document.getElementById('bottomNav');

const ui = {
  screen: 'list',
  flex: null,
  savedAdd: null,
  simple: null,
  legacy: [],
  navigation: 0,
  trips: [],
  entities: [],
  draft: null,
  candidatePool: [],
  selectedKeys: [],
  query: '',
  source: 'smart',
  smart: {
    request: '',
    location: '',
    anchor: '',
    themes: '',
    loading: false,
    error: '',
    planner: null,
    queriesTried: []
  },
  busy: false,
  deleting: false,
  listNotice: '',
  listSyncPending: false,
  mounted: false
};

const TYPE_ICON = { attraction: '🌿', hotel: '🏨', restaurant: '🍽', activity: '🎈' };
const TYPE_LABEL = { attraction: '景點', hotel: '住宿', restaurant: '餐廳', activity: '其他' };
const SOURCE_LABEL = { saved: '收藏', favorite: '最愛', external: '智慧候選', custom: '自己加入', history: '去過' };

function esc(value = '') {
  return String(value).replace(/[&<>'"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[c]));
}

function localToday() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function selectedSet() {
  return new Set(ui.selectedKeys);
}

function seedCandidates(extra = []) {
  const saved = ui.entities.map(candidateFromEntity).filter(Boolean);
  ui.candidatePool = mergeCandidatePool(saved, ui.candidatePool, extra);
}

function resetCandidateState() {
  ui.candidatePool = ui.entities.map(candidateFromEntity).filter(Boolean);
  ui.selectedKeys = [];
  ui.query = '';
  ui.source = 'smart';
  ui.smart = {
    request: '', location: '', anchor: '', themes: '',
    loading: false, error: '', planner: null, queriesTried: []
  };
}

async function loadData() {
  if (!window.TwinDB) throw new Error('TwinDB unavailable');
  const [trips, entities] = await Promise.all([
    TwinDB.getAll('itineraries'),
    TwinDB.getAll('entities')
  ]);
  ui.trips = trips.filter(isV2Trip);
  ui.legacy = trips.filter(t=>!isV2Trip(t));
  ui.entities = entities.filter(e => e && e.captureStatus !== 'inbox' && e.name);
}

function setNavActive() {
  if (!nav || window.TwinJournalShell?.snapshot?.().open) return;
  document.getElementById('appHeader').hidden=false;
  nav.hidden=false;
  nav.querySelectorAll('.nav-item').forEach(button => {
    const active = button.dataset.view === 'trips';
    button.classList.toggle('active', active);
    if (active) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  });
}

function pageHead(title, subtitle, action = '') {
  return `<div class="it2-head"><div><h1>${esc(title)}</h1><p>${esc(subtitle)}</p></div>${action}</div>`;
}

function tripDeleteButton(trip) {
  return `<button type="button" class="it2-btn it2-delete-trip" data-it2-delete-trip="${esc(trip.id)}" aria-label="刪除行程：${esc(trip.title || '未命名行程')}">刪除</button>`;
}

function tripCard(trip) {
  return `<div class="it2-list-card"><button class="it2-trip-card" data-it2-open="${esc(trip.id)}">
    <div class="it2-trip-card-main"><strong>${esc(trip.title)}</strong><span>${esc(formatDateLabel(trip.date))}${trip.endDate&&trip.endDate!==trip.date?' ～ '+esc(formatDateLabel(trip.endDate)):''}</span></div>
    <div class="it2-trip-card-meta"><span>${trip.stops?.length || 0} 個地點</span><span>›</span></div>
  </button><div class="it2-trip-actions"><button class="it2-btn it2-btn-primary" data-it2-day-open="${esc(trip.id)}">出遊模式</button>${tripDeleteButton(trip)}</div></div>`;
}

function renderList() {
  const { upcoming, past } = splitTrips(ui.trips);
  return `<section class="it2-page" data-it2-screen="list">
    ${pageHead('我的行程', '從收藏排半天、一天，或貼入自己的單日／多日旅行。', '<div class="it2-list-head-actions"><button class="it2-btn it2-btn-primary" data-flex-new>貼上文字／單日或多日</button><button class="it2-btn" data-it2-new>＋ 建立新行程</button></div>')}
    ${ui.listNotice?`<div class="it2-list-notice" role="status"><strong>${esc(ui.listNotice)}</strong>${ui.listSyncPending?`<span data-flex-sync-status>${esc(syncLabel())}</span><button type="button" class="it2-btn" data-it2-retry-sync>重新同步</button>`:''}</div>`:''}
    ${upcoming.length ? `<section class="it2-section"><div class="it2-section-title"><h2>即將出發</h2><span>${upcoming.length} 趟</span></div><div class="it2-trip-list">${upcoming.map(tripCard).join('')}</div></section>` : `
      <div class="it2-empty"><div class="it2-empty-icon">🗓</div><h2>還沒有下一趟行程</h2><p>從收藏選，或搜尋還沒存過的地方。</p><button class="it2-btn it2-btn-primary it2-btn-large" data-it2-new>建立第一個行程</button></div>`}
    ${past.length ? `<section class="it2-section"><div class="it2-section-title"><h2>過去行程</h2><span>${past.length} 趟</span></div><div class="it2-trip-list">${past.map(tripCard).join('')}</div></section>` : ''}
    ${ui.legacy.length?`<section class="it2-section"><h2>舊版行程</h2>${ui.legacy.map(t=>`<div class="it2-list-card"><button class="it2-trip-card" data-open-trip="${esc(t.id)}"><div class="it2-trip-card-main"><strong>${esc(t.title||'未命名行程')}</strong><span>${esc(t.date||'日期未定')}</span></div><span>›</span></button><div class="it2-trip-actions">${!(t.stops||[]).length&&String(t.notes||'').trim()?`<button class="it2-btn it2-btn-primary" data-flex-legacy="${esc(t.id)}">將既有備註整理成站點</button>`:''}${tripDeleteButton(t)}</div></div>`).join('')}</section>`:''}
  </section>`;
}

function renderCreate() {
  const draft = ui.draft || createTrip({ date: localToday() });
  ui.draft = draft;
  return `<section class="it2-page it2-flow" data-it2-screen="create">
    <button class="it2-back" data-it2-back-list>‹ 我的行程</button>
    <div class="it2-step">1 / 3</div>
    <h1>哪一天去哪？</h1>
    <p class="it2-lead">先決定日期就好，名稱可以讓 App 自動取。</p>
    <div class="it2-form-card">
      <label><span>日期</span><input id="it2Date" type="date" value="${esc(draft.date)}" /></label>
      <label><span>行程名稱 <small>可不填</small></span><input id="it2Title" type="text" value="${esc(draft.title || '')}" placeholder="例如：宜蘭一日遊" /></label>
      <label><span>預計出發</span><input id="it2Departure" type="time" value="${esc(draft.departureTime || '09:00')}" /></label>
    </div>
    <button class="it2-btn it2-btn-primary it2-btn-block" data-it2-to-pick>下一步：找地點</button>
  </section>`;
}

function filteredSavedCandidates() {
  const q = ui.query.trim().toLowerCase();
  let rows = ui.candidatePool.filter(c => c.entityId);
  if (ui.source === 'favorite') rows = rows.filter(c => c.favorite || c.source === 'favorite');
  if (q) rows = rows.filter(c => [c.title, c.address, ...(c.tags || [])].join(' ').toLowerCase().includes(q));
  return rows.sort((a, b) => Number(!!b.favorite) - Number(!!a.favorite) || String(a.title).localeCompare(String(b.title), 'zh-Hant'));
}

function smartCandidates() {
  return ui.candidatePool
    .filter(c => c.source === 'external')
    .sort((a, b) => (a.sourceRank ?? 999) - (b.sourceRank ?? 999) || (b.userRatingCount || 0) - (a.userRatingCount || 0));
}

function candidateMeta(candidate) {
  const bits = [candidate.source==='external'?'Google Maps':SOURCE_LABEL[candidate.source] || '候選'];
  if (candidate.address) bits.push(candidate.address);
  if (candidate.rating) bits.push(`★ ${candidate.rating}${candidate.userRatingCount ? ` (${candidate.userRatingCount})` : ''}`);
  return bits.join('・');
}

function candidateRow(candidate) {
  const checked = selectedSet().has(candidate.key);
  return `<button class="it2-place-row ${checked ? 'selected' : ''}" data-it2-candidate="${esc(candidate.key)}" aria-pressed="${checked}">
    <span class="it2-check">${checked ? '✓' : ''}</span>
    <span class="it2-place-icon">${TYPE_ICON[candidate.entityType] || '📍'}</span>
    <span class="it2-place-copy"><strong>${esc(candidate.title)}</strong><small>${esc(candidateMeta(candidate))}</small></span>
  </button>`;
}

function renderSelectedTray() {
  const selected = selectedCandidates(ui.candidatePool, ui.selectedKeys);
  if (!selected.length) return `<div class="it2-candidate-tray empty"><strong>候選池</strong><span>先把可能想去的地方放進來；還不會寫入正式行程。</span></div>`;
  return `<div class="it2-candidate-tray"><div class="it2-candidate-tray-head"><strong>候選池 ${selected.length}</strong><span>下一步確認後才加入行程</span></div><div class="it2-candidate-chips">${selected.map(c => `<button data-it2-candidate="${esc(c.key)}" title="移除候選">${esc(c.title)} ×</button>`).join('')}</div></div>`;
}

function renderSmartPanel() {
  const rows = smartCandidates();
  const searched = ui.smart.planner || ui.smart.queriesTried.length;
  return `<div class="it2-smart-panel">
    <label class="it2-smart-request"><span>你想怎麼玩？</span><textarea id="it2SmartRequest" rows="3" placeholder="例如：帶小孩去宜蘭一日，不想一直開車，想看動物，也要有雨天備案">${esc(ui.smart.request)}</textarea></label>
    <div class="it2-smart-grid">
      <label><span>縣市／區域 <small>可不填</small></span><input id="it2SmartLocation" value="${esc(ui.smart.location)}" placeholder="例如：宜蘭、礁溪" /></label>
      <label><span>主景點 <small>可不填</small></span><input id="it2SmartAnchor" value="${esc(ui.smart.anchor)}" placeholder="例如：斑比山丘" /></label>
      <label><span>主題 <small>可多個</small></span><input id="it2SmartThemes" value="${esc(ui.smart.themes)}" placeholder="動物、室內、親子餐廳" /></label>
    </div>
    <button class="it2-btn it2-btn-primary it2-btn-block" data-it2-smart-search ${ui.smart.loading ? 'disabled' : ''}>${ui.smart.loading ? '正在找候選景點…' : '✨ 找候選景點'}</button>
    ${ui.smart.error ? `<div class="it2-smart-error">${esc(ui.smart.error)}</div>` : ''}
    ${searched ? `<div class="it2-smart-summary">${esc(queryDisplay(ui.smart))}｜找到 ${rows.length} 個候選點</div>` : ''}
    <div class="it2-place-list it2-smart-results">${rows.length ? rows.map(candidateRow).join('') : '<div class="it2-mini-empty">輸入需求後，外部資料只會先進候選池；你確認後才會成為正式行程。</div>'}</div>
  </div>`;
}

function renderSavedPanel() {
  const rows = filteredSavedCandidates();
  return `<div class="it2-search"><span>⌕</span><input id="it2Search" value="${esc(ui.query)}" placeholder="搜尋收藏的景點、餐廳、住宿" /></div>
    <div class="it2-place-list">${rows.length ? rows.map(candidateRow).join('') : '<div class="it2-mini-empty">沒有符合的收藏資料。</div>'}</div>`;
}

function renderPick() {
  const favoriteCount = ui.candidatePool.filter(c => c.entityId && c.favorite).length;
  return `<section class="it2-page it2-flow it2-pick-page" data-it2-screen="pick">
    <button class="it2-back" data-it2-back-create>‹ 日期</button>
    <div class="it2-step">2 / 3</div>
    <h1>先找候選，再決定去哪</h1>
    <p class="it2-lead">行程來源不限收藏。可以直接說需求、指定區域或主景點，也可以從收藏挑。</p>
    ${renderSelectedTray()}
    <div class="it2-source-tabs it2-source-tabs-three">
      <button class="${ui.source === 'smart' ? 'active' : ''}" data-it2-source="smart">✨ 幫我找</button>
      <button class="${ui.source === 'saved' ? 'active' : ''}" data-it2-source="saved">收藏</button>
      <button class="${ui.source === 'favorite' ? 'active' : ''}" data-it2-source="favorite">♥ 最愛 ${favoriteCount ? `(${favoriteCount})` : ''}</button>
    </div>
    ${ui.source === 'smart' ? renderSmartPanel() : renderSavedPanel()}
    <div class="it2-manual"><span>找不到？</span><div class="it2-custom-row"><input id="it2Custom" placeholder="直接輸入地點名稱" /><button class="it2-btn" data-it2-add-custom>＋ 放入候選池</button></div></div>
    <div class="it2-sticky-action"><span>候選池 <strong>${ui.selectedKeys.length}</strong> 個</span><button class="it2-btn it2-btn-primary" data-it2-to-arrange ${ui.selectedKeys.length ? '' : 'disabled'}>確認並排順序</button></div>
  </section>`;
}

function visitLabel(stop,date){
  if(!realStop(stop))return '';
  const status=visitStatus(stop,date,stop.plannedTime);
  return status==='closed'?'<span class="simple-hours closed">這天已知不開放</span>':status==='unknown'?'<span class="simple-hours">營業待確認</span>':'';
}

function stopRow(stop, index, total, date) {
  const source = SOURCE_LABEL[stop.source] || TYPE_LABEL[stop.entityType] || '地點';
  return `<div class="it2-stop-row">
    <div class="it2-stop-index">${index + 1}</div>
    <div class="it2-stop-copy"><strong>${esc(stop.title)}</strong>${visitLabel(stop,date)}<small>${stop.plannedTime?esc(stop.plannedTime)+'・':''}${esc(source)}${stop.address ? `・${esc(stop.address)}` : ''}</small><label class="it2-stop-note">停車／午睡等備註<input data-it2-stop-note="${esc(stop.id)}" maxlength="200" value="${esc(stop.note)}"></label></div>
    <div class="it2-stop-actions">
      <button data-it2-move="up" data-index="${index}" aria-label="往上" ${index === 0 ? 'disabled' : ''}>↑</button>
      <button data-it2-move="down" data-index="${index}" aria-label="往下" ${index === total - 1 ? 'disabled' : ''}>↓</button>
      <button data-it2-remove data-index="${index}" aria-label="刪除">×</button>
    </div>
  </div>`;
}

function renderArrange() {
  const trip = ui.draft, simple=ui.simple;
  const invalid=trip.stops.filter(s=>visitStatus(s,trip.date,s.plannedTime)==='closed');
  const pending=simple?.reviewDate===trip.date?simple.pending||[]:[];
  const closed=simple?.reviewDate===trip.date?simple.closed||[]:[];
  return `<section class="it2-page it2-flow simple-arrange" data-it2-screen="arrange" data-trip-id="${esc(trip.id)}">
    <button class="it2-back" data-it2-back-list>我的行程</button>
    <div class="it2-builder-head"><div><h1>${esc(trip.title)}</h1><p>${esc(formatDateLabel(trip.date))}</p></div></div>
    <div class="simple-trip-fields"><label>出遊日期<input type="date" data-simple-date value="${esc(trip.date)}"></label><label>出發時間<input type="time" data-simple-depart value="${esc(trip.departureTime)}"></label></div>
    ${simple?.anchor?`<div class="simple-panel"><h2>要幫你排嗎？</h2><div class="hero-actions"><button class="btn" data-simple-auto="half" ${simple.planning?'disabled':''}>排半天</button><button class="btn" data-simple-auto="day" ${simple.planning?'disabled':''}>排一天</button></div><p role="status">${esc(simple.planning?'正在找主地點附近可順遊的地方…':simple.details||'保留你選的地點，再補順路的午餐和休息。')}</p></div>`:''}
    ${invalid.length?`<p class="simple-hours closed" role="alert">這個日期有不開放的站點：${invalid.map(s=>esc(s.title)).join('、')}。請改日期，或移除該站再儲存。</p>`:''}
    ${closed.length?`<p class="simple-hours closed" role="status">已略過不開放的建議：${closed.slice(0,4).map(x=>esc(x.candidate.title)).join('、')}。</p>`:''}
    ${pending.length?`<details class="simple-extra"><summary>待確認的地點（${pending.length}，未排入）</summary><ul>${pending.slice(0,8).map(x=>`<li>${esc(x.candidate.title)}：該日營業時間待確認</li>`).join('')}</ul></details>`:''}
    <div class="it2-timeline">
      <div class="it2-fixed-stop"><span class="it2-stop-index">⌂</span><div><strong>${esc(trip.departureTime || '09:00')} 出發</strong><small>從家裡開始</small></div></div>
      <div class="it2-stop-list">${trip.stops.length ? trip.stops.map((s, i) => stopRow(s, i, trip.stops.length,trip.date)).join('') : '<div class="it2-mini-empty">候選池還沒有確認任何地點。</div>'}</div>
      <div class="it2-fixed-stop"><span class="it2-stop-index">⌂</span><div><strong>回家</strong><small>最後一站</small></div></div>
    </div>
    <button class="it2-btn" data-it2-back-pick>新增或更換站點</button>
    <details class="simple-extra"><summary>更多設定（名稱、備案與路線）</summary><div data-simple-road-tools></div><label>行程名稱 <input data-simple-title maxlength="100" value="${esc(trip.title)}"></label>
    <div class="it2-form-card"><label><span>雨天備案／臨時改道</span><textarea rows="2" maxlength="300" data-it2-day-backup placeholder="例如：下雨改去室內，目的地與地址先寫在這裡">${esc(trip.dayBackup)}</textarea></label></div>
    </details><p class="simple-trip-error" role="alert"></p>
    <button class="it2-btn it2-btn-primary it2-btn-block" data-it2-save ${trip.stops.length&&!invalid.length ? '' : 'disabled'}>${ui.trips.some(t => t.id === trip.id) ? '儲存修改' : '完成行程'}</button>
  </section>`;
}

function realStop(stop) {
  return !(stop.kind==='custom'&&!stop.address&&['午餐','午睡/休息'].includes(stop.title.normalize('NFKC')));
}
function dayLink(stop) {
  if(!realStop(stop))return '';
  const point=Number.isFinite(stop.latitude)&&Number.isFinite(stop.longitude)?`${stop.latitude},${stop.longitude}`:'';
  const query=stop.placeId?.startsWith('QA_')&&stop.address?.includes('驗收範例')?point:(stop.address||point||stop.title);
  const params=new URLSearchParams({api:'1',query});
  if(stop.placeId&&!stop.placeId.startsWith('QA_'))params.set('query_place_id',stop.placeId);
  return `https://www.google.com/maps/search/?${params}`;
}

function renderDay() {
  const trip=ui.draft, next=trip.stops.find(s=>!s.dayDone), nextId=next?.id;
  const nextGeo=next&&(next.address?.includes('驗收範例')?null:next.address||next.title);
  const maps=nextGeo?`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent('親子景點或餐廳 '+nextGeo)}`:'https://www.google.com/maps/search/?api=1&query=%E8%A6%AA%E5%AD%90%E6%99%AF%E9%BB%9E';
  const mapStops=trip.stops.filter(s=>realStop(s)&&s.address&&!s.placeId?.startsWith('QA_'));
  const route=mapStops.length>1?`https://www.google.com/maps/dir/?${new URLSearchParams({api:'1',origin:mapStops[0].address,destination:mapStops.at(-1).address,travelmode:'driving',...(mapStops.length>2?{waypoints:mapStops.slice(1,-1).map(s=>s.address).join('|')}:{})})}`:'';
  const cards=trip.stops.map(s=>{
    const url=visitStatus(s,trip.date,s.plannedTime)==='closed'?'':dayLink(s);
    return `<article class="it2-form-card it2-day-stop ${s.id===nextId?'next':''}"><div><small>${s.dayDone?'已完成':s.id===nextId?'下一站':'待出發'}${s.plannedTime?`・${esc(s.plannedTime)}`:''}</small><h3>${esc(s.title)}</h3>${visitLabel(s,trip.date)}${s.address?`<p>${esc(s.address)}</p>`:''}${s.note?`<p>${esc(s.note)}</p>`:''}</div><div class="hero-actions">${url?`<a class="it2-btn" href="${esc(url)}" target="_blank" rel="noopener noreferrer">導航</a>`:''}<button class="it2-btn" data-it2-day-toggle="${esc(s.id)}">${s.dayDone?'復原':'完成這站'}</button></div></article>`;
  }).join('');
  return `<section class="it2-page it2-flow" data-it2-screen="day"><button class="it2-back" data-it2-back-list>‹ 我的行程</button>
    ${pageHead(trip.title,formatDateLabel(trip.date),' <div class="hero-actions"><button class="it2-btn" data-it2-day-edit>編輯行程</button><button class="it2-btn it2-btn-primary" data-it2-day-journal>寫旅遊日誌</button></div>')}
    <p>預計 ${esc(trip.departureTime)} 出發。已存行程可離線查看；地圖導航需要網路。</p>
    <div class="hero-actions"><button class="btn" data-view-jump="pack">外出包</button>${route?`<a class="btn" href="${esc(route)}" target="_blank" rel="noopener noreferrer">地圖看整條路線</a>`:''}${nextId?`<a class="btn" href="${esc(maps)}" target="_blank" rel="noopener noreferrer">到 Google 地圖找備案</a>`:''}</div>
    ${trip.dayBackup?`<section class="it2-form-card it2-day-stop"><h2>雨天備案／臨時改道</h2><p>${esc(trip.dayBackup)}</p></section>`:''}
    ${!nextId?'<p role="status">今天的站點都完成了。</p>':''}${cards}</section>`;
}

async function toggleDayStop(id,button) {
  if(ui.busy||ui.screen!=='day')return;
  const tripId=ui.draft.id;
  ui.busy=true;button.disabled=true;
  try {
    const fresh=await TwinDB.get('itineraries',tripId);
    if(!isV2Trip(fresh)||!fresh.stops.some(s=>s.id===id))throw new Error('missing stop');
    const updated={...fresh,updatedAt:new Date().toISOString(),stops:fresh.stops.map(s=>s.id===id?{...s,dayDone:!s.dayDone}:s)};
    await TwinDB.put('itineraries',updated);markTripDirty();window.dispatchEvent(new CustomEvent('trip-local-changed',{detail:{trip:updated}}));
    if(ui.screen==='day'&&ui.draft?.id===tripId&&root.contains(button)){ui.draft=updated;render();}
  } catch {if(root.contains(button)){button.disabled=false;button.insertAdjacentHTML('afterend','<span role="alert">無法儲存進度，請再試一次。</span>');}}
  finally {ui.busy=false;}
}

function render() {
  if (!root) return;
  setNavActive();
  root.innerHTML = ui.screen === 'saved-add' ? renderSavedAdd() : ui.screen === 'flex' ? renderFlex(ui.flex) : ui.screen === 'simple' ? renderSimplePick() : ui.screen === 'create' ? renderCreate() : ui.screen === 'pick' ? renderPick() : ui.screen === 'arrange' ? renderArrange() : ui.screen === 'day' ? renderDay() : renderList();
  if(ui.screen==='flex')bindFlexDrag(root,(row,target)=>{const command={dataset:{flexAction:'drag-move',flexTarget:target.dataset.flexStop},closest:selector=>row.closest(selector)};runFlexAction(command);});
  ui.mounted = true;
}

async function openList() {
  const navigation=++ui.navigation;
  ui.busy = true;
  try {
    await loadData();
    if(navigation!==ui.navigation)return;
    ui.screen = 'list';
    ui.flex = null;
    ui.draft = null;
    ui.simple = null;
    resetCandidateState();
    render();
    window.scrollTo({ top: 0, behavior: 'instant' });
  } finally {
    ui.busy = false;
  }
}

function openAnchorDraft(result){
  if(!result||!Array.isArray(result.plan)||!result.plan.length)throw Error('行程草稿不完整');
  ui.navigation++;ui.flex=newFlex();
  ui.flex.plan=result.plan;ui.flex.title=result.title;
  ui.flex.trip=createTrip({...ui.flex.trip,origin:result.origin||null,destination:result.origin||null});
  ui.flex.roadDisplay=result.roadDisplay||[];
  ui.flex.start=result.plan[0].date;ui.flex.mode='plan';ui.flex.editing=false;ui.flex.dirty=true;
  ui.flex.notice=result.roadDisplay?.length?'已按取得的 Google 道路車程安排時間；未取得的仍為粗估／待確認。非即時交通，出發前請重新查詢。':'這是自動搭配的草稿。車程依直線距離粗估，並非即時導航；營業／適齡限制請出發前核對。';
  ui.flex.anchorWarnings=result.warnings||[];
  ui.screen='flex';render();window.scrollTo({top:0,behavior:'instant'});
}

function startFlex(){
  ui.navigation++;ui.flex=newFlex();ui.screen='flex';render();window.scrollTo({top:0,behavior:'instant'});
}
async function importLegacyNotes(id){
  const navigation=++ui.navigation;
  const trip=await TwinDB.get('itineraries',id);
  if(navigation!==ui.navigation)return;
  ui.flex=legacyNotesFlex(trip);ui.screen='flex';render();window.scrollTo({top:0,behavior:'instant'});
}
async function openTrip(id,{day=false}={}) {
  const navigation=++ui.navigation;
  await loadData();
  if(navigation!==ui.navigation)return;
  const trip = ui.trips.find(t => t.id === id);
  if (!trip) return openList();
  if(trip.flex?.version===1){ui.flex=existingFlex(trip,{day});ui.screen='flex';render();window.scrollTo({top:0,behavior:'instant'});return;}
  ui.draft = createTrip({ ...trip, createdAt: trip.createdAt });
  ui.simple = {anchor:null,details:'',isNew:false};
  resetCandidateState();
  seedCandidates((trip.stops || []).map(candidateFromStop).filter(Boolean));
  ui.selectedKeys = (trip.stops || []).map(s => s.candidateKey || (s.entityId ? `entity:${s.entityId}` : s.placeId ? `place:${s.placeId}` : s.kind === 'custom' ? `custom:${s.id}` : '')).filter(Boolean);
  if (trip.plannerInput) {
    ui.smart = { ...ui.smart, ...trip.plannerInput };
    ui.smart.themes = Array.isArray(trip.plannerInput.themes) ? trip.plannerInput.themes.join('、') : (trip.plannerInput.themes || '');
  }
  ui.screen = day ? 'day' : 'arrange';
  render();
  window.scrollTo({top:0,behavior:'instant'});
}

function renderSimplePick(){
  const f=ui.simple;
  const normalized=f.query.toLocaleLowerCase();
  const saved=ui.entities.filter(e=>e.placeMatchStatus!=='collection'&&(!normalized || [e.name,e.address,e.county,e.district].filter(Boolean).join(' ').toLocaleLowerCase().includes(normalized)));
  const row=c=>`<button type="button" class="it2-place-row" data-simple-candidate="${esc(c.key)}"><span class="it2-place-icon">${TYPE_ICON[c.entityType]||'📍'}</span><span class="it2-place-copy"><strong>${esc(c.title)}</strong><small>${esc(c.address||'位置未確認')}</small></span></button>`;
  return `<section class="it2-page it2-flow" data-it2-screen="simple">
    <button class="it2-back" data-it2-back-list>我的行程</button><h1>想去哪裡？</h1><p class="it2-lead">選一個景點、飯店或餐廳，就可以開始排。</p><button class="it2-btn" data-flex-new>貼上文字／單日或多日</button>
    <form id="simpleTripSearch" class="simple-inline"><label class="simple-sr" for="simpleAnchorQuery">地點名稱</label><input id="simpleAnchorQuery" name="query" type="search" value="${esc(f.query)}" placeholder="例如：木柵動物園" maxlength="100"><button class="btn primary" type="submit" ${f.loading?'disabled':''}>${f.loading?'搜尋中':'搜尋'}</button></form>
    ${f.searched?`<div class="it2-section-title"><h2>外部搜尋</h2><span>Google Maps</span></div><div class="it2-place-list">${f.external.length?f.external.map(row).join(''):`<p role="status">${esc(f.error||'沒有找到外部地點，可以改用收藏或地點名稱。')}</p>`}</div>`:''}
    ${f.query?`<button class="it2-btn" data-simple-use-name>先用「${esc(f.query)}」排</button>`:''}
    <div class="it2-section-title"><h2>我的收藏</h2></div><div class="it2-place-list">${saved.length?saved.slice(0,12).map(candidateFromEntity).filter(Boolean).map(row).join(''):'<p>收藏沒有符合的地點。</p>'}</div></section>`;
}

async function startSimple(){
  const navigation=++ui.navigation;
  await loadData();
  if(navigation!==ui.navigation)return;
  ui.draft=createTrip({date:localToday()});resetCandidateState();
  ui.simple={query:'',external:[],searched:false,loading:false,error:'',anchor:null,isNew:true,details:''};
  ui.screen='simple';
  render();
  window.scrollTo({top:0,behavior:'instant'});
}

async function searchSimple(form){
  const f=ui.simple, query=form.elements.query.value.trim();
  if(!query||f?.loading)return;
  f.query=query;f.loading=true;f.error='';render();
  try{
    if(!navigator.onLine)throw new Error('目前離線');
    const r=await fetch('/api/place-search',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({name:query})});
    const body=await r.json();
    if(!r.ok)throw new Error('外部搜尋未連線');
    f.external=(Array.isArray(body.candidates)?body.candidates:[]).map(candidateFromExternal).filter(Boolean).slice(0,8);
  }catch{f.external=[];f.error='目前無法搜尋外部地點，仍可用名稱或收藏開始。';}
  finally{f.searched=true;f.loading=false;if(ui.simple===f&&ui.screen==='simple'&&root.querySelector('[data-it2-screen="simple"]'))render();}
}

function useSimpleAnchor(candidate){
  if(!candidate)return;
  seedCandidates([candidate]);ui.selectedKeys=[candidate.key];
  materializeSelected();
  ui.draft.title=candidate.title+'出遊';
  ui.simple={anchor:candidate,isNew:true,details:'',duration:''};
  ui.screen='arrange';
  render();
  window.scrollTo({top:0,behavior:'instant'});
}

function renderSavedAdd(){
 const a=ui.savedAdd,days=a.trip.flex.planDays,d=days.find(x=>x.id===a.dayId)||days[0];
 return `<section class="it2-page it2-flow" data-it2-screen="saved-add">
 <button class="it2-back" data-it2-saved-cancel>‹ 返回行程</button>
 ${pageHead('加入收藏景點',a.trip.title)}<div class="it2-form-card">
 <h2>${esc(a.entity.name)}</h2><label>安排在哪一天？<select id="savedAddDay">${days.map((x,i)=>`<option value="${esc(x.id)}" ${x.id===d.id?'selected':''}>Day ${i+1} · ${esc(x.date)}</option>`).join('')}</select></label>
 <label>放在什麼位置？<select id="savedAddBefore">${d.stops.map((x,i)=>`<option value="${esc(x.id)}" ${a.beforeId===x.id?'selected':''}>第 ${i+1} 站之前：${esc(x.time?x.time+' ':'')}${esc(x.title)}</option>`).join('')}<option value="" ${!a.beforeId?'selected':''}>當天最後一站</option></select></label>
 <label>時間（可留空）<input id="savedAddTime" value="${esc(a.time)}" placeholder="例如：早餐後、09:30"></label>
 <label>安排方式<select id="savedAddKind"><option value="main" ${!a.alternative?'selected':''}>主要站點</option><option value="alt" ${a.alternative?'selected':''}>備選景點（有空再去）</option></select></label>
 ${a.trip.flex.actualDays?'<small>出遊模式也會新增為待出發，已回報的進度不變。</small>':''}
 <p role="alert">${esc(a.error||'')}</p><button class="it2-btn it2-btn-primary it2-btn-block" data-it2-saved-confirm ${ui.busy?'disabled':''}>確認加入並儲存</button></div></section>`;
}
async function confirmSavedAdd(){
 if(ui.busy||ui.screen!=='saved-add')return;
 const a=ui.savedAdd,navToken=ui.navigation;
 ui.busy=true;a.error='';render();
 try{
  const added=addSavedPlace(a.trip.flex.planDays,a.trip.flex.actualDays,a.entity,a);
  const f=existingFlex(a.trip);f.plan=added.plan;f.actual=added.actual;f.dirty=true;
  await persistFlex(f);
  const fresh=await TwinDB.get('itineraries',a.trip.id);
  if(!fresh?.flex?.planDays?.find(d=>d.id===a.dayId)?.stops.some(s=>s.id===added.stop.id))throw Error('儲存尚未確認，請重新開啟行程核對。');
  if(navToken!==ui.navigation)return;
  ui.savedAdd=null;ui.flex=existingFlex(fresh);ui.flex.notice='已加入「'+a.entity.name+'」・'+fresh.flex.planDays.find(d=>d.id===a.dayId).date+(a.alternative?'・備選':'・主要站點');
  ui.screen='flex';render();
  root.querySelector('[data-flex-stop="'+CSS.escape(added.stop.id)+'"]')?.scrollIntoView({block:'center'});
 }catch(err){if(navToken===ui.navigation){a.error=err.message||'未完成儲存，請再試一次。';render();}}
 finally{ui.busy=false;if(ui.screen==='saved-add'&&navToken===ui.navigation)render();}
}
async function planFromEntity(entityId,tripId=''){
  if(tripId){
    const navigation=++ui.navigation;
    await loadData();
    if(navigation!==ui.navigation)return;
    const trip=ui.trips.find(t=>t.id===tripId),entity=ui.entities.find(e=>e.id===entityId);
    if(!trip||!entity)throw Error('行程或收藏已變更');
    if(trip.flex?.version===1){
      const day=trip.flex.planDays[0];if(!day)throw Error('行程沒有日期');
      ui.draft=null;ui.flex=null;ui.savedAdd={trip,entity,dayId:day.id,beforeId:'',time:'',alternative:false,error:''};
      ui.screen='saved-add';render();window.scrollTo({top:0,behavior:'instant'});return;
    }
    await openTrip(tripId);
    if(ui.draft?.id!==tripId||ui.screen!=='arrange')return;
    const candidate=candidateFromEntity(entity);
    if(!candidate)return;
    seedCandidates([candidate]);ui.selectedKeys=toggleSelectionOrder(ui.selectedKeys,candidate.key,true);
    materializeSelected();ui.screen='arrange';render();
    return;
  }
  await startSimple();
  if(ui.screen==='simple'&&root.querySelector('[data-it2-screen="simple"]'))useSimpleAnchor(candidateFromEntity(ui.entities.find(e=>e.id===entityId)));
}
async function planFromExternal(place){
  await startSimple();
  if(ui.screen==='simple'&&root.querySelector('[data-it2-screen="simple"]'))useSimpleAnchor(candidateFromExternal(place));
}

async function draftMore(duration){
  const f=ui.simple, anchor=f?.anchor;
  if(!anchor||f.planning)return;
  if(ui.draft.stops.length>1&&!window.confirm('重新產生建議會替換之前的建議站點，保留你選的主地點。繼續？'))return;
  const draft=ui.draft, date=draft.date, departureTime=draft.departureTime;
  if(!isVisitDate(date)){f.details='請先選正確的出遊日期。';render();return;}
  f.planning=true;f.details='';render();
  let outlook=[], unavailable=false, checkedAnchor=null, partial=false;
  try{
    const r=await fetch('/api/itinerary-candidates',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({
      date, departureTime, duration, timezone:'Asia/Taipei', anchor:anchor.title, anchorPlaceId:anchor.placeId, anchorLatitude:anchor.latitude, anchorLongitude:anchor.longitude, location:anchor.address, request:`以 ${anchor.title} 為主，找附近親子餐廳${duration==='day'?'、一個適合幼童的順遊景點':''}。`,themes:['親子餐廳','親子景點'],limit:15
    })});
    if(!r.ok)throw new Error('候選服務未連線');
    const b=await r.json();
    outlook=(Array.isArray(b.candidates)?b.candidates:[]).map(candidateFromExternal).filter(Boolean);
    partial=b.partial===true;
    checkedAnchor=b.anchor&&b.anchor.placeId===anchor.placeId?candidateFromExternal(b.anchor):null;
  }catch{unavailable=true;}
  finally{f.planning=false;}
  if(ui.simple!==f||ui.draft!==draft||!root.querySelector('[data-it2-screen="arrange"]'))return;
  if(draft.date!==date||draft.departureTime!==departureTime){f.details='日期或時間已更改，請重新排行程。';render();return;}
  const local=ui.entities.map(candidateFromEntity).filter(Boolean);
  const checked=checkedAnchor?{...anchor,visitEvidence:[...anchor.visitEvidence.filter(x=>x.source!=='provider'),...checkedAnchor.visitEvidence],businessStatus:checkedAnchor.businessStatus}:anchor;
  const result=makeSimpleDraft({anchor:checked,candidates:[...outlook,...local],duration,departureTime,date});
  const {rows,pending,closed,anchorStatus}=result;
  Object.assign(f,{reviewDate:date,pending,closed});
  if(anchorStatus==='closed'){
    const plannedTime=rows.find(row=>row.candidate?.key===anchor.key)?.time||'';
    ui.draft.stops=ui.draft.stops.map(stop=>stop.candidateKey===anchor.key?{...stop,plannedTime,visitEvidence:checked.visitEvidence,businessStatus:checked.businessStatus}:stop);
    f.details='你選的主地點這個時段不開放，已保留原地點，請改日期或換地點。';
    render();return;
  }
  const anchorOld=draft.stops.find(s=>s.candidateKey===anchor.key);
  const slots=rows.map(row=>({...row,candidate:row.candidate||candidateFromCustom(row.role)}));
  seedCandidates(slots.map(x=>x.candidate));
  ui.selectedKeys=slots.map(x=>x.candidate.key);
  materializeSelected();
  const previousStops=new Map(ui.draft.stops.map(s=>[s.candidateKey,s]));
  ui.draft.stops=slots.map(slot=>{
    const stop=previousStops.get(slot.candidate.key);
    return {...stop,plannedTime:slot.time,visitEvidence:slot.candidate.visitEvidence,businessStatus:slot.candidate.businessStatus,note:stop.candidateKey===anchor.key&&anchorOld?.note?anchorOld.note:slot.note};
  });
  f.duration=duration;
  const namedAdditions=slots.filter(slot=>slot.role!=='主地點'&&slot.candidate.source!=='custom').length;
  f.details=unavailable||partial?'部分外部資料暫時查不到。未確認的地點不會自動排入。':namedAdditions?'已按 Google Maps 或場館公告的時段排入建議；車程是估算，出發前請再確認。':'這天沒有查到符合營業時段的附近建議，已保留你選的地點。';
  render();
}

function syncBasicFields() {
  if (!ui.draft) return;
  const date = document.getElementById('it2Date')?.value || ui.draft.date;
  const title = document.getElementById('it2Title')?.value || '';
  const departureTime = document.getElementById('it2Departure')?.value || '09:00';
  ui.draft = createTrip({ ...ui.draft, date, title, departureTime, createdAt: ui.draft.createdAt });
}

function syncSmartFields() {
  const request = document.getElementById('it2SmartRequest')?.value ?? ui.smart.request;
  const location = document.getElementById('it2SmartLocation')?.value ?? ui.smart.location;
  const anchor = document.getElementById('it2SmartAnchor')?.value ?? ui.smart.anchor;
  const themes = document.getElementById('it2SmartThemes')?.value ?? ui.smart.themes;
  ui.smart = { ...ui.smart, request, location, anchor, themes };
  return normalizePlannerInput({ request, location, anchor, themes });
}

async function searchSmartCandidates() {
  if (ui.smart.loading) return;
  const plannerInput = syncSmartFields();
  if (!plannerInput.request && !plannerInput.location && !plannerInput.anchor && !plannerInput.themes.length) {
    ui.smart.error = '至少輸入一句需求、區域、主景點或主題。';
    render();
    return;
  }
  ui.smart.loading = true;
  ui.smart.error = '';
  render();
  try {
    const response = await fetch('/api/itinerary-candidates', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...plannerInput, limit: 15 })
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.message || body.error || `候選搜尋失敗 (${response.status})`);
    const external = (body.candidates || []).map(candidateFromExternal).filter(Boolean);
    ui.candidatePool = mergeCandidatePool(ui.candidatePool, external);
    ui.smart.planner = body.planner || null;
    ui.smart.queriesTried = body.queriesTried || [];
    if (!external.length) ui.smart.error = '沒有找到合適候選點，可以換一種說法或縮小區域。';
  } catch (error) {
    ui.smart.error = `目前無法取得外部候選景點：${error.message || '請稍後再試'}`;
  } finally {
    ui.smart.loading = false;
    render();
  }
}

function materializeSelected() {
  if (!ui.draft) return;
  const plannerInput = normalizePlannerInput(ui.smart);
  const base = createTrip({ ...ui.draft, plannerInput, createdAt: ui.draft.createdAt });
  ui.draft = withCandidates(base, ui.candidatePool, ui.selectedKeys);
}

async function saveDraft() {
  if (!ui.draft?.stops?.length || ui.busy || !isVisitDate(ui.draft.date) || ui.draft.stops.some(s=>visitStatus(s,ui.draft.date,s.plannedTime)==='closed')) return;
  ui.busy = true;
  const navToken=ui.navigation;
  try {
    const checked=ui.draft;
    const saved = createTrip({ ...checked, stops:checked.stops.map(stopForStorage), status: 'planned', createdAt: checked.createdAt });
    await TwinDB.put('itineraries', saved);markTripDirty();window.dispatchEvent(new CustomEvent('trip-local-changed',{detail:{trip:saved}}));
    if(navToken===ui.navigation&&root.querySelector('[data-it2-screen="arrange"]'))await openTrip(saved.id,{day:true});
  } catch {
    const status=root.querySelector('.simple-trip-error');
    if(status)status.textContent='行程沒有完成儲存，草稿仍在。請再試一次。';
  } finally {
    ui.busy = false;
  }
}

async function deleteTrip(id) {
  if (ui.screen!=='list'||ui.busy||ui.deleting) return;
  const trip=[...ui.trips,...ui.legacy].find(t=>t.id===id);
  if (!trip) return;
  const title=trip.title||'未命名行程';
  const date=trip.date||'日期未定';
  if (!window.confirm(`確定刪除「${title}」？（${date}）\n這會刪除這趟行程，已建立的旅遊日誌和收藏不會被刪除。`)) return;
  const navigation=ui.navigation;
  ui.deleting=true;
  try {
    const current=await TwinDB.get('itineraries',id);
    if (current&&JSON.stringify(current)!==JSON.stringify(trip)) throw new Error('changed');
    if (current) await TwinDB.remove('itineraries',id);
    if (await TwinDB.get('itineraries',id)) throw new Error('not_removed');
    ui.listNotice=`已刪除「${title}」`;
    ui.listSyncPending=true;markTripDirty();window.dispatchEvent(new CustomEvent('trip-local-changed',{detail:{id}}));
  } catch {
    ui.listSyncPending=false;ui.listNotice='行程已變動或未能刪除，請確認清單後再試。';
  } finally {
    ui.deleting=false;
    if(navigation===ui.navigation&&ui.screen==='list'&&root.querySelector('[data-it2-screen="list"]')) {
      try { await loadData(); if(navigation===ui.navigation&&ui.screen==='list') render(); }
      catch { ui.listNotice='未能重新讀取行程，請重新開啟清單。'; if(navigation===ui.navigation) render(); }
    }
  }
}

function runFlexAction(button){
 if(ui.busy||ui.screen!=='flex')return;ui.busy=true;
 const enabled=[...root.querySelectorAll('button[data-flex-action]:not(:disabled),button[data-flex-drag]:not(:disabled)')];
 enabled.forEach(b=>b.disabled=true);
 void flexAction(ui.flex,button,{render,back:openList}).finally(()=>{ui.busy=false;enabled.forEach(b=>{if(b.isConnected)b.disabled=false;});});
}
function onRootClick(event) {
  const button = event.target.closest('button');
  if (!button || !root?.contains(button)) return;
  if(button.matches('[data-it2-saved-confirm]'))return void confirmSavedAdd();
  if(button.matches('[data-it2-saved-cancel]'))return void openTrip(ui.savedAdd.trip.id);
  if(button.matches('[data-it2-delete-trip]'))return void deleteTrip(button.dataset.it2DeleteTrip);
  if(button.matches('[data-it2-retry-sync]'))return retryTripSync();
  if(button.matches('[data-flex-new]'))return startFlex();
  if(button.matches('[data-flex-legacy]'))return void importLegacyNotes(button.dataset.flexLegacy).catch(()=>{void openList();});
  if(ui.screen==='flex'&&button.matches('[data-flex-action]')){
    return runFlexAction(button);
  }
  if (button.matches('[data-it2-new]')) return void startSimple();
  if (button.matches('[data-simple-candidate]')) {
    const key=button.dataset.simpleCandidate;
    return useSimpleAnchor(key.startsWith('entity:')?candidateFromEntity(ui.entities.find(e=>e.id===key.slice(7))):ui.simple.external.find(c=>c.key===key));
  }
  if (button.matches('[data-simple-use-name]')) {
    const value=document.getElementById('simpleAnchorQuery')?.value.trim();
    return useSimpleAnchor(candidateFromCustom(value||''));
  }
  if (button.matches('[data-simple-auto]')) return void draftMore(button.dataset.simpleAuto);
  if (button.matches('[data-it2-back-list]')) return void openList();
  if (button.matches('[data-it2-to-pick]')) { syncBasicFields(); seedCandidates(); ui.screen = 'pick'; render(); return; }
  if (button.matches('[data-it2-back-create]')) { ui.screen = 'create'; render(); return; }
  if (button.matches('[data-it2-source]')) { ui.source = button.dataset.it2Source; render(); return; }
  if (button.matches('[data-it2-candidate]')) {
    const key = button.dataset.it2Candidate;
    const willSelect = !selectedSet().has(key);
    ui.selectedKeys = toggleSelectionOrder(ui.selectedKeys, key, willSelect);
    render();
    return;
  }
  if (button.matches('[data-it2-add-custom]')) {
    const input = document.getElementById('it2Custom');
    const candidate = candidateFromCustom(input?.value || '');
    if (candidate) {
      ui.candidatePool = mergeCandidatePool(ui.candidatePool, [candidate]);
      ui.selectedKeys = toggleSelectionOrder(ui.selectedKeys, candidate.key, true);
      render();
    }
    return;
  }
  if (button.matches('[data-it2-smart-search]')) return void searchSmartCandidates();
  if (button.matches('[data-it2-to-arrange]')) {
    materializeSelected();
    ui.screen = 'arrange';
    render();
    return;
  }
  if (button.matches('[data-it2-back-pick]')) {
    ui.selectedKeys = (ui.draft?.stops || []).map(s => s.candidateKey).filter(Boolean);
    seedCandidates((ui.draft?.stops || []).map(candidateFromStop).filter(Boolean));
    ui.screen = 'pick';
    render();
    return;
  }
  if (button.matches('[data-it2-edit-basic]')) { ui.screen = 'create'; render(); return; }
  if (button.matches('[data-it2-move]')) {
    const index = Number(button.dataset.index);
    const to = button.dataset.it2Move === 'up' ? index - 1 : index + 1;
    ui.draft = moveStop(ui.draft, index, to);
    render();
    return;
  }
  if (button.matches('[data-it2-remove]')) {
    const index = Number(button.dataset.index);
    const removed = ui.draft.stops[index];
    if(removed?.candidateKey===ui.simple?.anchor?.key){ui.simple.anchor=null;ui.simple.pending=[];ui.simple.closed=[];}
    if (removed?.candidateKey) ui.selectedKeys = toggleSelectionOrder(ui.selectedKeys, removed.candidateKey, false);
    ui.draft = removeStop(ui.draft, index);
    render();
    return;
  }
  if (button.matches('[data-it2-save]')) return void saveDraft();
  if (button.matches('[data-it2-open]')) return void openTrip(button.dataset.it2Open);
  if (button.matches('[data-it2-day-open]')) return void openTrip(button.dataset.it2DayOpen,{day:true});
  if (button.matches('[data-it2-day-edit]')) return void openTrip(ui.draft.id);
  if (button.matches('[data-it2-day-journal]')) {
    const trip=ui.draft;if(!trip)return;
    let visited=trip.stops.filter(s=>s.dayDone&&realStop(s));
    if(!visited.length){
      if(!window.confirm('還沒有勾選完成地點。如果確實依計畫出遊，可帶入原計畫作為可編輯日誌。是否帶入？'))return;
      visited=trip.stops.filter(realStop);
    }
    const places=visited.map(s=>s.title).filter(Boolean);
    const summary=trip.date+'\n'+visited.map(s=>journalStopLine({time:s.plannedTime,title:s.title,note:s.note,url:journalIntroUrl(s.url)||journalEntityIntro(ui.entities.find(e=>e.id===s.entityId)||{})})).join('\n');
    Promise.resolve().then(()=>window.TwinJournalShell.openDraft({
      entryDate:trip.date,title:trip.title,places,tripRef:trip.id,
      tags:['行程日誌'], summary
    })).catch(()=>{if(root.contains(button))button.insertAdjacentHTML('afterend','<small role="alert">日誌尚未就緒，請再試一次。</small>');});
    return;
  }
  if (button.matches('[data-it2-day-toggle]')) return void toggleDayStop(button.dataset.it2DayToggle,button);
}

function onRootInput(event) {
  if(ui.screen==='saved-add'&&ui.savedAdd){
    const a=ui.savedAdd,t=event.target;
    if(t.id==='savedAddDay'){a.dayId=t.value;a.beforeId='';render();}
    if(t.id==='savedAddBefore')a.beforeId=t.value;
    if(t.id==='savedAddTime')a.time=t.value;
    if(t.id==='savedAddKind')a.alternative=t.value==='alt';
    return;
  }
  if(ui.screen==='flex'&&ui.flex){flexInput(ui.flex,event);return;}
  if(ui.screen==='arrange'&&ui.draft){
    if(event.target?.matches('[data-simple-date]')&&event.target.value)ui.draft.date=event.target.value;
    if(event.target?.matches('[data-simple-depart]')&&event.target.value)ui.draft.departureTime=event.target.value;
    if(event.target?.matches('[data-simple-title]'))ui.draft.title=event.target.value;
    if(event.target?.matches('[data-it2-day-backup]'))ui.draft.dayBackup=event.target.value;
    const id=event.target?.dataset.it2StopNote;
    if(id){const stop=ui.draft.stops.find(s=>s.id===id);if(stop)stop.note=event.target.value;}
  }
  if (event.target?.id === 'it2Search') {
    ui.query = event.target.value || '';
    const caret = event.target.selectionStart;
    render();
    const next = document.getElementById('it2Search');
    next?.focus();
    if (Number.isInteger(caret)) next?.setSelectionRange(caret, caret);
    return;
  }
  if (event.target?.id === 'it2SmartRequest') ui.smart.request = event.target.value || '';
  if (event.target?.id === 'it2SmartLocation') ui.smart.location = event.target.value || '';
  if (event.target?.id === 'it2SmartAnchor') ui.smart.anchor = event.target.value || '';
  if (event.target?.id === 'it2SmartThemes') ui.smart.themes = event.target.value || '';
}

function interceptTripNavigation(event) {
  const trigger = event.target.closest('[data-view="trips"], [data-view-jump="trips"]');
  if(ui.screen==='flex'&&ui.flex?.dirty&&event.target.closest('#bottomNav [data-view],#bottomNav [data-journal-nav]')) {
    if(!window.confirm('尚有未儲存調整，確定離開？')){event.preventDefault();event.stopImmediatePropagation();return;}
    ui.flex.dirty=false;
  }
  if (!trigger) {if(event.target.closest('[data-view], [data-view-jump], [data-open-trip], [data-trip-companion]'))ui.navigation++;return;}
  event.preventDefault();
  event.stopPropagation();
  event.stopImmediatePropagation();
  void openList();
}

window.addEventListener('trip-cloud-synced',()=>{
 if(ui.screen!=='list'||!root?.querySelector('[data-it2-screen="list"]'))return;
 const navToken=ui.navigation;void loadData().then(()=>{if(navToken===ui.navigation&&ui.screen==='list'&&root.querySelector('[data-it2-screen="list"]'))render();}).catch(()=>{});
});
document.addEventListener('click', interceptTripNavigation, true);
root?.addEventListener('click', onRootClick, true);
root?.addEventListener('input', onRootInput, true);
root?.addEventListener('change', event=>{
  if(ui.screen!=='arrange'||!ui.draft||!event.target?.matches('[data-simple-date],[data-simple-depart]'))return;
  if(ui.simple)ui.simple.details='日期或時間已調整。若要更新建議，可重新排半天或一天。';
  render();
}, true);
root?.addEventListener('submit',event=>{if(event.target.id==='simpleTripSearch'){event.preventDefault();void searchSimple(event.target);}});

window.TwinItineraryV2 = Object.freeze({
  open: openList,
  openTrip,
  planFromEntity,
  planFromExternal,
  startSimple,
  startFlex,
  openAnchorDraft,
  importLegacyNotes,
  version: 'J2A-1'
});
