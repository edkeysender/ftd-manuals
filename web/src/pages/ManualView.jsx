import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, GROUPS, ASSEMBLY_TYPES, manualType, readFileAsBase64, LANGUAGES, language } from '../api.js';
import ModulePicker from '../components/ModulePicker.jsx';
import ActionMenu from '../components/ActionMenu.jsx';
import { useToast, useAuth } from '../App.jsx';
import { t, plural, locale } from '../i18n.jsx';
import { usePresence, PresenceBar } from '../components/Presence.jsx';

export default function ManualView() {
  const { slug } = useParams();
  const [data, setData] = useState(null);
  const [editing, setEditing] = useState(false);
  // who else has this manual open — a warning when two people edit its chapters at once
  const others = usePresence(slug ? `manual:${slug}` : null, editing ? 'edit' : 'view');
  const [lang, setLang] = useState(() => (LANGUAGES.some((L) => L.code === locale()) ? locale() : 'en')); // follows the console language
  const toast = useToast();
  const { isAdmin, canEdit } = useAuth();
  const [releasing, setReleasing] = useState(false);
  const navigate = useNavigate();

  const load = useCallback(() => api.manual(slug, lang).then(setData).catch((e) => toast(e.message, 'err')), [slug, lang]);
  const q = lang !== 'en' ? `?lang=${lang}` : '';
  useEffect(() => {
    load();
  }, [load]);

  const [pdfBusy, setPdfBusy] = useState(false);
  /**
   * The PDF is printed by the browser on the console machine, which takes a moment on a long
   * manual — so it is fetched rather than linked, and the reason is shown when the machine has
   * no browser to print with.
   */
  async function exportPdf() {
    setPdfBusy(true);
    try {
      const res = await fetch(`/api/manuals/${slug}/export.pdf${q}`);
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `${res.status} ${res.statusText}`);
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement('a');
      a.href = url;
      a.download = `${slug}${lang !== 'en' ? `-${lang}` : ''}.pdf`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
    } catch (e) {
      toast(e.message, 'err');
    } finally {
      setPdfBusy(false);
    }
  }

  // In-document anchors (TOC, revision record) must not fight the hash router:
  // intercept them and scroll to the target instead.
  const onDocClick = (e) => {
    const a = e.target.closest('a[href^="#"]');
    if (!a) return;
    e.preventDefault();
    const el = document.getElementById(a.getAttribute('href').slice(1));
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  if (!data) return <div className="page"><div className="empty">{t('Loading…')}</div></div>;
  const { manual, chapters, state } = data;
  const drafts = chapters.filter((c) => c.isDraft).length;
  const missing = chapters.filter((c) => c.missing).length;
  const untranslated = chapters.filter((c) => c.langFallback).length;
  // Pictures a chapter asks for that the owner no longer has: the printed manual would have a hole.
  const missingPictures = data.missingAssets || [];
  // Cross-references to modules this manual does not carry: they print as plain words.
  const missingRefs = data.missingRefs || [];

  return (
    <div className="page page-wide">
      <div className="crumbs">
        <Link to="/manuals">{t('Manuals')}</Link> / {manual.name}
      </div>
      <PresenceBar others={others} mode={editing ? 'edit' : 'view'} what="manual" />
      <div className="page-head">
        <div>
          <h1>
            {manual.code && <span className="manual-code">{manual.code}</span>} {manual.name}
          </h1>
          <div className="meta-chips">
            {manual.group && <span className="chip">{t((GROUPS.find(([k]) => k === manual.group) || [])[1])}</span>}
            <span className="chip" title={t(manualType(manual.manual).desc)}>
              <span className={`manual-kind ${manualType(manual.manual).kind}`}>{t(manualType(manual.manual).kind)}</span>{' '}
              {t(manualType(manual.manual).label)}
            </span>
            <span className="chip">{plural(chapters.length, 'chapter')}</span>
            {state &&
              (state.released && !state.changed ? (
                <span className="badge badge-released" title={state.released.note || ''}>
                  {t('Issue {issue} · Rev {revision}', { issue: state.released.issue, revision: state.released.revision })} · {dots(state.released.date)}
                </span>
              ) : state.released ? (
                <span
                  className="badge badge-in-review"
                  title={t('The chapters changed since Issue {issue} Rev {revision} — the pages print Rev {next} as a draft until it is released', {
                    issue: state.released.issue,
                    revision: state.released.revision,
                    next: state.next.revision,
                  })}
                >
                  {t('Rev {next} not released', { next: state.next.revision })}
                </span>
              ) : (
                <span className="badge badge-draft">{t('Never released')}</span>
              ))}
            {drafts > 0 && <span className="badge badge-in-review">{t('{n} from draft', { n: drafts })}</span>}
            {missing > 0 && <span className="badge badge-missing">{t('{n} without doc', { n: missing })}</span>}
            {missingPictures.length > 0 && (
              <span
                className="badge badge-missing"
                title={missingPictures.map((a) => `${a.title}: ${a.name}`).join(', ')}
              >
                {t('{pictures} missing', { pictures: plural(missingPictures.length, 'picture') })}
              </span>
            )}
            {missingRefs.length > 0 && (
              <span className="badge badge-draft" title={missingRefs.map((x) => t('{chapter} refers to {target}, which is not in this manual', { chapter: x.title, target: x.text || x.target })).join('\n')}>
                {t('{n} unresolved references', { n: missingRefs.length })}
              </span>
            )}
            {untranslated > 0 && (
              <span className="badge badge-draft" title={t('{chapters} shown in English — no {language} translation', { chapters: plural(untranslated, 'chapter'), language: t(language(lang).label) })}>
                {t('{n} in English', { n: untranslated })}
              </span>
            )}
            {drafts === 0 && missing === 0 && chapters.length > 0 && <span className="badge badge-released">{t('All released')}</span>}
          </div>
          {data.installation && (
            <div className={`hint ${data.installation.released ? '' : 'warn'}`}>
              {t('Installation')}: <Link to={`/installations/${data.installation.slug}`}>{data.installation.name}</Link>
              {data.installation.released ? ` · ${t('wiring {v} printed', { v: data.installation.version })}` : ` · ${t('no released wiring yet — the wiring chapter is left out')}`}
            </div>
          )}
        </div>
        <div className="btn-row">
          {LANGUAGES.length > 1 && (
            <div className="mode-toggle" title={t('Language of the compiled manual — chapters without a translation fall back to English (flagged)')}>
              {LANGUAGES.map((L) => (
                <button key={L.code} className={lang === L.code ? 'active' : ''} onClick={() => setLang(L.code)}>
                  {t(L.short)}
                </button>
              ))}
            </div>
          )}
          <button className="btn" onClick={() => setEditing(true)}>{t('Edit manual')}</button>
          {canEdit && state && <button className="btn" onClick={() => setReleasing(true)}>{t('Release…')}</button>}
          <ActionMenu
            className="btn btn-primary"
            label={pdfBusy ? t('Printing…') : lang !== 'en' ? t('Export ({lang})', { lang: t(language(lang).short) }) : t('Export')}
            title={t('PDF, HTML or print — in the language shown')}
            disabled={pdfBusy}
            items={[
              { label: t('PDF'), hint: t('The document as it prints: A4 pages with the header on each'), onClick: exportPdf },
              {
                label: t('HTML'),
                hint: t('One standalone file, pictures included'),
                href: `/api/manuals/${slug}/export.html?download${lang !== 'en' ? `&lang=${lang}` : ''}`,
                download: true,
              },
              { label: t('Print'), hint: t('Opens the document in a new tab — print it from the browser'), href: `/api/manuals/${slug}/export.html${q}` },
            ]}
          />
          {isAdmin && (
            <button
              className="btn btn-danger"
              onClick={() => {
                if (confirm(t('Delete manual "{name}"? Module docs are not affected.', { name: manual.name }))) {
                  api.deleteManual(slug).then(() => navigate('/manuals')).catch((e) => toast(e.message, 'err'));
                }
              }}
            >
              {t('Delete')}
            </button>
          )}
        </div>
      </div>

      {chapters.length === 0 ? (
        <div className="empty">{t('This manual has no modules yet — click')} <strong>{t('Edit manual')}</strong> {t('to add chapters.')}</div>
      ) : (
        <div className="manual-shell" onClick={onDocClick}>
          <style>{data.css}</style>
          <div className="manual-render" dangerouslySetInnerHTML={{ __html: data.html }} />
        </div>
      )}

      {releasing && (
        <ReleaseManual
          manual={manual}
          state={state}
          onClose={() => setReleasing(false)}
          onReleased={(r) => {
            setReleasing(false);
            toast(t('Released as Issue {issue} Rev {revision}', { issue: r.issue, revision: r.revision }));
            load();
          }}
        />
      )}
      {editing && (
        <EditManual
          manual={manual}
          hasCover={data.hasCover}
          onClose={() => setEditing(false)}
          onSaved={() => {
            setEditing(false);
            toast(t('Manual updated'));
            load();
          }}
        />
      )}
    </div>
  );
}

/** 2026-09-28T… → 28.09.2026, as the header prints it. */
const dots = (iso) => String(iso || '').slice(0, 10).split('-').reverse().join('.');

/**
 * Release the assembled manual: the next revision of its issue, or a new issue. The server refuses
 * while a chapter is a draft or has no doc, while a picture is missing, or when nothing changed —
 * the dialog shows why before anyone presses the button.
 */
function ReleaseManual({ manual, state, onClose, onReleased }) {
  const toast = useToast();
  const [newIssue, setNewIssue] = useState(false);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const first = !state.released;
  const stamp = newIssue ? state.nextIssue : state.next;
  const blocked = state.blockers.length > 0;
  const unchanged = !state.changed;

  async function release() {
    setBusy(true);
    try {
      const res = await api.releaseManual(manual.slug, { newIssue, note: note.trim() });
      onReleased(res.released);
    } catch (e) {
      toast(e.message, 'err');
      setBusy(false);
    }
  }

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal">
        <div className="modal-head">
          <h2>{t('Release manual')}</h2>
          <span className="steps" />
          <button className="btn-icon" onClick={onClose}>✕</button>
        </div>
        <div className="modal-body">
          {blocked ? (
            <div className="field">
              <span className="field-label">{t('Not yet — first:')}</span>
              <ul className="release-blockers">
                {state.blockers.map((b) => (
                  <li key={b}>{b}</li>
                ))}
              </ul>
            </div>
          ) : unchanged ? (
            <p>
              {t('Nothing changed since Issue {issue} Rev {revision} — that is the release in effect.', {
                issue: state.released.issue,
                revision: state.released.revision,
              })}
            </p>
          ) : (
            <div className="form-grid">
              {first ? (
                <p>{t('First release — Issue 1 · Rev 0')}</p>
              ) : (
                <div className="field">
                  <label className="radio-row">
                    <input type="radio" checked={!newIssue} onChange={() => setNewIssue(false)} />
                    {t('Revision — Issue {issue} · Rev {revision}', { issue: state.next.issue, revision: state.next.revision })}
                  </label>
                  <label className="radio-row">
                    <input type="radio" checked={newIssue} onChange={() => setNewIssue(true)} />
                    {t('New issue — Issue {issue} · Rev 0', { issue: state.nextIssue.issue })}
                  </label>
                </div>
              )}
              <label className="field">
                <span className="field-label">{t('What changed')}</span>
                <textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} />
                <span className="hint">{t('Printed in the manual’s revision record.')}</span>
              </label>
            </div>
          )}
        </div>
        <div className="modal-foot">
          <button className="btn" onClick={onClose}>{t('Cancel')}</button>
          <button className="btn btn-primary" disabled={blocked || unchanged || busy} onClick={release}>
            {busy ? t('Releasing…') : t('Release as Issue {issue} Rev {revision}', { issue: stamp.issue, revision: stamp.revision })}
          </button>
        </div>
      </div>
    </div>
  );
}

function EditManual({ manual, hasCover, onClose, onSaved }) {
  const toast = useToast();
  const [name, setName] = useState(manual.name);
  const [code, setCode] = useState(manual.code || '');
  const [group, setGroup] = useState(manual.group || '');
  const [type, setType] = useState(manual.manual || 'customer');
  const [device, setDevice] = useState(manual.device || '');
  const [serialNumber, setSerialNumber] = useState(manual.serialNumber || '');
  const [operator, setOperator] = useState(manual.operator || '');
  const [installation, setInstallation] = useState(manual.installation || '');
  const [installations, setInstallations] = useState([]);
  useEffect(() => { api.installations().then(setInstallations).catch(() => {}); }, []);
  const [modules, setModules] = useState([]);
  const [selected, setSelected] = useState(manual.modules);
  const [cover, setCover] = useState(null); // pending upload
  const [busy, setBusy] = useState(false);
  const fileRef = useRef(null);

  useEffect(() => {
    api.modules().then(setModules).catch((e) => toast(e.message, 'err'));
  }, []);

  async function save() {
    setBusy(true);
    try {
      await api.updateManual(manual.slug, { name: name.trim(), code: code.trim() || null, group: group || null, manual: type, modules: selected, device, serialNumber, operator, installation });
      if (cover) await api.uploadManualCover(manual.slug, cover);
      onSaved();
    } catch (e) {
      toast(e.message, 'err');
      setBusy(false);
    }
  }

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal modal-wide">
        <div className="modal-head">
          <h2>{t('Edit manual')}</h2>
          <span className="steps" />
          <button className="btn-icon" onClick={onClose}>✕</button>
        </div>
        <div className="modal-body">
          <div className="form-grid">
            <div className="pair">
              <label style={{ width: 130 }}>
                {t('Short code')}
                <input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="FCOM" />
              </label>
              <label style={{ flex: 1 }}>
                {t('Manual name')}
                <input value={name} onChange={(e) => setName(e.target.value)} placeholder={t('Flight Crew Operating Manual')} />
              </label>
              <label>
                {t('Group')}
                <select value={group} onChange={(e) => setGroup(e.target.value)}>
                  <option value="">{t('— none —')}</option>
                  {GROUPS.map(([k, l]) => (
                    <option key={k} value={k}>{t(l)}</option>
                  ))}
                </select>
              </label>
              <label>
                {t('Type')}
                <select value={type} onChange={(e) => setType(e.target.value)} title={t('Which manual of each module is compiled into this document')}>
                  {ASSEMBLY_TYPES.map((mt) => (
                    <option key={mt.id} value={mt.id}>{t(mt.label)}</option>
                  ))}
                </select>
              </label>
            </div>
            <label>
              {t('Installation')}
              <select value={installation} onChange={(e) => setInstallation(e.target.value)}>
                <option value="">{t('— none (cover fields below) —')}</option>
                {installations.map((i) => <option key={i.slug} value={i.slug}>{i.name}{i.serialNumber ? ` · ${i.serialNumber}` : ''}</option>)}
              </select>
            </label>
            {installation && <p className="hint">{t('Device, serial number and operator are taken from the installation.')}</p>}
            <div className="pair">
              <label style={{ flex: 2 }}>
                {t('Device')}
                <input value={device} disabled={!!installation} onChange={(e) => setDevice(e.target.value)} placeholder={t('e.g. B737-800 FNPT II MCC')} />
              </label>
              <label style={{ flex: 1 }}>
                {t('Serial number')}
                <input value={serialNumber} disabled={!!installation} onChange={(e) => setSerialNumber(e.target.value)} />
              </label>
              <label style={{ flex: 1.5 }}>
                {t('Operator')}
                <input value={operator} disabled={!!installation} onChange={(e) => setOperator(e.target.value)} placeholder={t('Training organisation')} />
              </label>
            </div>
            <div className="field">
              <span className="field-label">{t('Cover illustration')}</span>
              <div className="pair">
                {(cover || hasCover) && (
                  <img
                    className="cover-thumb"
                    alt={t('cover')}
                    src={cover ? `data:${cover.type};base64,${cover.dataBase64}` : `/api/manuals/${manual.slug}/cover?v=${manual.updatedAt}`}
                  />
                )}
                <button className="btn" onClick={() => fileRef.current?.click()}>
                  {cover ? t('Selected: {name}', { name: cover.name }) : hasCover ? t('Replace image…') : t('Choose image…')}
                </button>
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/*"
                  hidden
                  onChange={async (e) => {
                    if (e.target.files[0]) setCover(await readFileAsBase64(e.target.files[0]));
                    e.target.value = '';
                  }}
                />
                <span className="hint">{t('Shown on the cover page under the header box (e.g. the simulator line-art).')}</span>
              </div>
            </div>
            <div className="field">
              <span className="field-label">{t('Modules — pick and order the chapters ({type} of each)', { type: t(manualType(type).label).toLowerCase() })}</span>
              <ModulePicker modules={modules} selected={selected} onChange={setSelected} manual={type} />
            </div>
          </div>
        </div>
        <div className="modal-foot">
          <button className="btn" onClick={onClose}>{t('Cancel')}</button>
          <button className="btn btn-primary" disabled={!name.trim() || busy} onClick={save}>
            {busy ? t('Saving…') : t('Save')}
          </button>
        </div>
      </div>
    </div>
  );
}
