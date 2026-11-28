'use client';

import { AlertTriangle, CalendarDays, CheckCircle2, ClipboardList, FileText, FileUp, GitBranch, Mic, Pencil, Pill, Plus, ShieldAlert, ShieldCheck, Upload, Volume2, X } from 'lucide-react';
import { type ChangeEvent, type FormEvent, useEffect, useRef, useState } from 'react';
import { getDraftBlockers, type CareItem, type Discrepancy, type Language, type SourceRef } from '@/lib/domain';
import { CARE_KINDS, groundedCandidates, missingFields, parseSource, SOURCE_TEXT_LIMIT } from '@/lib/import-care';
import { readSourceFile, SOURCE_FILE_LIMIT } from '@/lib/import-files';
import { useCareRelay } from '@/lib/store';
import { voiceAdapters } from '@/lib/voice';
import { Button } from './ui/button';
import { Card } from './ui/card';
import { Textarea } from './ui/textarea';
import { PageHeading } from './care-ui';
import styles from './CarePlan.module.css';

const itemIcons = { medication: Pill, appointment: CalendarDays, precaution: ShieldCheck, warning: ShieldAlert, duty: ClipboardList };

function localId(prefix: string) {
  return `${prefix}-${globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`}`;
}

function displayDate(value?: string) {
  if (!value) return undefined;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.valueOf()) ? new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeZone: 'UTC' }).format(date) : value;
}

const translationFields: ReadonlyArray<{ key: Language; label: string }> = [
  { key: 'ta', label: 'Tamil' }, { key: 'hi', label: 'Hindi' }, { key: 'hinglish', label: 'Hinglish' },
];

type ImportKind = 'discharge' | 'transcript';

function ImportSource({ onClose, onImport }: {
  onClose: () => void;
  onImport: (source: SourceRef, items: CareItem[]) => Promise<boolean>;
}) {
  const { setSetting } = useCareRelay();
  const [kind, setKind] = useState<ImportKind>('discharge');
  const [consent, setConsent] = useState(false);
  const [cloudReady, setCloudReady] = useState(false);
  const [cloudConsent, setCloudConsent] = useState(false);
  const [label, setLabel] = useState('');
  const [text, setText] = useState('');
  const [image, setImage] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const lifecycle = useRef<AbortController | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    lifecycle.current = controller;
    fetch('/api/extract', { signal: controller.signal }).then(response => response.json()).then(reply => setCloudReady(reply.available === true)).catch(() => {});
    return () => controller.abort();
  }, []);

  useEffect(() => () => { if (image) URL.revokeObjectURL(image); }, [image]);

  async function chooseFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file || !consent || busy) return;
    event.target.value = '';
    setBusy(true);
    setMessage('');
    const signal = lifecycle.current?.signal;
    const previewable = file.size <= SOURCE_FILE_LIMIT && /^image\/(png|jpeg|webp|gif|bmp|avif)$/.test(file.type);
    try {
      const result = await readSourceFile(file);
      if (signal?.aborted) return;
      if (result.text || !text.trim()) {
        setLabel(file.name.slice(0, 120));
        setImage(previewable ? URL.createObjectURL(file) : '');
        setText(result.text);
      }
      setMessage(result.note ? `${result.note}${!result.text && text.trim() ? ' Your previous source text is still in the form.' : ''}` : 'File read. Review the text and correct any extraction errors before adding it.');
    } catch {
      if (!signal?.aborted) setMessage('The file could not be read. Paste or dictate text from the original source below.');
    } finally {
      if (!signal?.aborted) setBusy(false);
    }
  }

  async function addToDraft(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!text.trim() || !consent || busy) return;
    setBusy(true);
    const signal = lifecycle.current?.signal;
    const source: SourceRef = { id: localId('source'), label: label.trim() || (kind === 'discharge' ? 'Discharge instructions' : 'Consultation transcript'), kind, quote: text.trim() };
    let items = parseSource(source);
    if (cloudReady && cloudConsent) {
      try {
        const reply = await fetch('/api/extract', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ source, syntheticConsent: true, cloudConsent: true }),
          signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(12_000)]) : AbortSignal.timeout(12_000),
        });
        if (reply.ok) {
          const extracted = (await reply.json()).items;
          if (Array.isArray(extracted)) items = extracted;
        }
      } catch {
        // Keep the local result and the entire source text if the server is unavailable.
      }
    }
    if (signal?.aborted) return;
    setSetting('importConsent', true);
    if (await onImport(source, items)) onClose();
    else setBusy(false);
  }

  return (
    <section className={`panel ${styles.box}`} aria-labelledby="care-import-title">
      <div className={styles.boxHeading}>
        <div><h2 id="care-import-title">Import source</h2><p>Use a synthetic discharge file or a consultation transcript.</p></div>
        <button type="button" className={styles.iconButton} aria-label="Close source import" onClick={onClose} disabled={busy}><X size={20} /></button>
      </div>
      <form className={styles.form} onSubmit={addToDraft}>
        <label className={styles.check}><input type="checkbox" checked={consent} onChange={event => setConsent(event.target.checked)} disabled={busy} /> I consent to import this fictional material into the demo.</label>
        <div className={styles.formColumns}>
          <label className={styles.field}>Source type<select value={kind} onChange={event => setKind(event.target.value as ImportKind)} disabled={busy}>
            <option value="discharge">Discharge summary</option><option value="transcript">Consultation transcript</option>
          </select></label>
          <label className={styles.field}>Source name<input value={label} onChange={event => setLabel(event.target.value)} maxLength={120} placeholder="Source filename or title" disabled={busy} /></label>
        </div>
        <div className={styles.actions}>
          <input ref={fileInput} className={styles.hidden} type="file" accept="application/pdf,image/*,text/*,.txt,.md,.csv,.vtt,.srt,.json" onChange={chooseFile} disabled={!consent || busy} />
          <button type="button" className="button secondary" onClick={() => fileInput.current?.click()} disabled={!consent || busy}><FileUp size={17} /> Choose file</button>
        </div>
        {kind === 'transcript' && <p className={styles.notice}>Upload a transcript export or paste its text below.</p>}
        {image && <img className={styles.imagePreview} src={image} alt="Uploaded synthetic source for transcription" />}
        {message && <p className={styles.notice} role="status">{message}</p>}
        <label className={styles.field}>Source text<Textarea rows={6} value={text} onChange={event => setText(event.target.value)} maxLength={SOURCE_TEXT_LIMIT} disabled={!consent || busy} placeholder={'Paste instructions here. One instruction per line helps extraction.\nMedication: [name], [dosage], [timing]'} /></label>
        {cloudReady && <label className={styles.check}><input type="checkbox" checked={cloudConsent} onChange={event => setCloudConsent(event.target.checked)} disabled={!consent || busy} /> I agree to send this synthetic text through Vercel AI Gateway for extraction.</label>}
        <div className={styles.actions}><button className="button primary" type="submit" disabled={!consent || !text.trim() || busy}><Upload size={17} />{busy ? 'Reading source…' : 'Extract into draft'}</button></div>
      </form>
    </section>
  );
}

function EditItem({ item, issues, onSave, onClose, onDelete }: {
  item: CareItem;
  issues: Discrepancy[];
  onSave: (item: CareItem, resolved: string[]) => void;
  onClose: () => void;
  onDelete?: () => void;
}) {
  const { state, setSetting, pilot } = useCareRelay();
  const [form, setForm] = useState(item);
  const [confirmed, setConfirmed] = useState(false);
  const [resolved, setResolved] = useState<string[]>([]);
  const [showWispr, setShowWispr] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [voiceStatus, setVoiceStatus] = useState('');
  const [listening, setListening] = useState(false);
  const [translating, setTranslating] = useState(false);
  const [translationStatus, setTranslationStatus] = useState('');
  const instructionField = useRef<HTMLTextAreaElement>(null);
  const recording = useRef<ReturnType<typeof voiceAdapters.browser.start>>(undefined);
  const translationRequest = useRef<AbortController>(null);

  useEffect(() => () => {
    recording.current?.cancel();
    translationRequest.current?.abort();
  }, []);

  const missing = missingFields(form);
  const requiresCriticalConfirmation = form.kind === 'medication' || form.kind === 'appointment';
  const changedTamilWording = Boolean(form.translations?.ta && form.translations.ta !== item.translations?.ta);
  const requiresConfirmation = changedTamilWording || requiresCriticalConfirmation || Boolean(item.review) || issues.length > 0;

  function update(patch: Partial<CareItem>) {
    if (translationRequest.current) {
      translationRequest.current.abort();
      translationRequest.current = null;
      setTranslating(false);
      setTranslationStatus('');
    }
    setForm(current => {
      const canonicalChanged = (['kind', 'instruction', 'timing', 'dosage', 'date'] as const).some(key => key in patch && patch[key] !== current[key]);
      return { ...current, ...(canonicalChanged ? { translations: undefined } : {}), ...patch };
    });
    setConfirmed(false);
    setResolved([]);
  }

  async function draftTamil() {
    if (translationRequest.current || form.translations?.ta || !form.instruction.trim()) return;
    const request = new AbortController();
    translationRequest.current = request;
    setTranslating(true);
    setTranslationStatus('');
    try {
      const response = await fetch('/api/translate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: form.instruction }),
        signal: request.signal,
      });
      const result = await response.json();
      if (request.signal.aborted) return;
      if (!response.ok || typeof result.translation !== 'string') {
        setTranslationStatus(result.error || 'Tamil draft unavailable. You can enter the wording below.');
        return;
      }
      translationRequest.current = null;
      update({ translations: { ...form.translations, ta: result.translation } });
      setTranslationStatus('Tamil draft added. Check it against the original before saving.');
    } catch {
      if (!request.signal.aborted) setTranslationStatus('Tamil draft unavailable. You can enter the wording below.');
    } finally {
      if (!request.signal.aborted) {
        translationRequest.current = null;
        setTranslating(false);
      }
    }
  }

  function updateCritical(field: 'dose' | 'timing' | 'date', value: string) {
    const key = field === 'dose' ? 'dosage' : field;
    const previous = form[key];
    const humanDate = field === 'date' && previous && Number.isFinite(new Date(`${previous}T00:00:00Z`).valueOf())
      ? new Intl.DateTimeFormat('en-US', { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(`${previous}T00:00:00Z`)) : undefined;
    const old = [previous, humanDate].find(text => text && form.instruction.toLowerCase().includes(text.toLowerCase()));
    let index = old ? form.instruction.toLowerCase().indexOf(old.toLowerCase()) : -1;
    const replacement = old && previous && old !== previous && field === 'date' && value
      ? new Intl.DateTimeFormat('en-US', { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(`${value}T00:00:00Z`)) : value;
    const end = index + (old?.length ?? 0);
    if (field === 'timing' && index > 0 && /^(?:at|after|before|with|every|once|twice|in the)\b/i.test(replacement)) {
      const qualifier = form.instruction.slice(0, index).match(/\b(?:in the|at|with|before|after)\s+$/i)?.[0];
      if (qualifier) index -= qualifier.length;
    }
    const instruction = old && index >= 0 && replacement ? `${form.instruction.slice(0, index)}${replacement}${form.instruction.slice(end)}` : form.instruction;
    update({ [key]: value || undefined, instruction });
  }

  function dictateInBrowser() {
    if (!state.settings.recordingConsent) return;
    if (listening) {
      recording.current?.stop();
      return;
    }
    setListening(true);
    setVoiceStatus('Listening for the replacement instruction…');
    recording.current = voiceAdapters.browser.start({
      language: state.participants.find(person => person.role === 'clinician')?.language ?? 'en',
      dictionary: [],
      onInterim: () => {},
      onProcessing: () => setVoiceStatus('Transcribing…'),
      onFocus: () => instructionField.current?.focus(),
      onResult: result => {
        setListening(false);
        update({ instruction: result.transcript.slice(0, 2500) });
        setVoiceStatus(result.confidence !== undefined && result.confidence < .55 ? 'Some words may have been missed. Edit the transcript and confirm it against the source.' : 'Review the dictated text and confirm it against the source.');
        instructionField.current?.focus();
      },
      onError: reason => {
        setListening(false);
        setVoiceStatus(reason === 'permission' ? 'Microphone permission is unavailable. Type or paste the correction below.' : reason === 'empty' ? 'No speech came through. Try again or type the correction.' : 'Browser dictation is unavailable. Use text or installed Wispr Flow.');
      },
    });
  }

  function useSource(source: SourceRef) {
    const candidate = parseSource(source).find(value => value.kind === form.kind) ?? groundedCandidates(source, [{ kind: form.kind, quote: source.quote }])[0];
    if (!candidate) return;
    update({ instruction: candidate.instruction, dosage: candidate.dosage, timing: candidate.timing, date: candidate.date });
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (listening || translating || missing.length || (requiresConfirmation && !confirmed)) return;
    const approved = { ...form, title: form.title.trim(), instruction: form.instruction.trim(), dosage: form.dosage?.trim(), timing: form.timing?.trim(), review: undefined };
    if (form.keywords !== item.keywords) approved.keywords = form.keywords?.map(phrase => phrase.trim()).filter(Boolean);
    if (Object.keys(approved).some(key => !['sourceRefs', 'review'].includes(key) && approved[key as keyof CareItem] !== item[key as keyof CareItem]) || !approved.sourceRefs.length) {
      approved.sourceRefs = [...approved.sourceRefs, { id: localId('clinician'), label: 'Clinician review', kind: 'clinician', quote: approved.instruction }];
    }
    onSave(approved, resolved);
  }

  return (
    <section className={`panel ${styles.box} ${styles.editor}`} aria-labelledby="care-editor-heading">
      <div className={styles.boxHeading}>
        <div><h2 id="care-editor-heading">{onDelete ? 'Review instruction' : 'Add instruction'}</h2><p>Check each detail against the original source before saving.</p></div>
        <button className={styles.iconButton} type="button" onClick={onClose} aria-label="Close instruction editor"><X size={20} /></button>
      </div>
      <form className={styles.form} onSubmit={save}>
        {issues.map(issue => <div className={styles.conflictEditor} key={issue.id}>
          <strong>{issue.title}</strong>
          <div className={styles.citationGrid}>{issue.sources.map((source, index) => <div className={styles.citation} key={`${source.id}-${index}`}>
            <span>{source.label}{source.locator ? ` · ${source.locator}` : ''}</span><q>{source.quote}</q><button type="button" className="button secondary" onClick={() => useSource(source)}>Use this wording</button>
          </div>)}</div>
          <label className={styles.check}><input type="checkbox" checked={resolved.includes(issue.id)} onChange={event => setResolved(current => event.target.checked ? [...current, issue.id] : current.filter(id => id !== issue.id))} /> I reconciled this source conflict.</label>
        </div>)}
        <div className={styles.formColumns}>
          <label className={styles.field}>Type<select value={form.kind} onChange={event => update({ kind: event.target.value as CareItem['kind'], timing: undefined, dosage: undefined, date: undefined, keywords: undefined })}>{CARE_KINDS.map(kind => <option key={kind.value} value={kind.value}>{kind.label}</option>)}</select></label>
          <label className={styles.field}>Title<input value={form.title} required maxLength={180} onChange={event => update({ title: event.target.value })} /></label>
        </div>
        {form.kind === 'medication' && <div className={styles.formColumns}>
          <label className={styles.field}>Dosage<input value={form.dosage ?? ''} required maxLength={120} onChange={event => updateCritical('dose', event.target.value)} /></label>
          <label className={styles.field}>Timing<input value={form.timing ?? ''} required maxLength={120} onChange={event => updateCritical('timing', event.target.value)} /></label>
        </div>}
        {form.kind === 'appointment' && <div className={styles.formColumns}>
          <label className={styles.field}>Appointment date<input type="date" value={form.date ?? ''} required onChange={event => updateCritical('date', event.target.value)} /></label>
          <label className={styles.field}>Appointment time<input value={form.timing ?? ''} maxLength={120} onChange={event => updateCritical('timing', event.target.value)} /></label>
        </div>}
        <label className={styles.field}>Instruction for patients and caregivers<textarea ref={instructionField} value={form.instruction} required rows={3} maxLength={2500} onChange={event => update({ instruction: event.target.value })} /></label>
        {form.kind === 'warning' && <label className={styles.field}>Phrases to match in recovery check-ins<input value={form.keywords?.join(', ') ?? ''} onChange={event => update({ keywords: event.target.value.split(/,\s*/) })} placeholder="Enter the exact warning phrases stated in the plan" /></label>}
        <div className={styles.actions}><button className="button secondary" type="button" onClick={() => setShowWispr(current => !current)} aria-expanded={showWispr}><Mic size={17} /> Voice correction</button></div>
        {showWispr && <div className={styles.connector}>
          <p>Wispr Flow enters text through its installed desktop shortcut, Android Flow Bubble, or iOS keyboard.</p>
          <div className={styles.actions}>
            <button className="button secondary" type="button" disabled={listening} onClick={() => { instructionField.current?.focus(); setVoiceStatus('Instruction field focused. Activate Wispr Flow on your device.'); }}>Focus for Wispr Flow</button>
          </div>
          <label className={styles.check}><input type="checkbox" checked={state.settings.recordingConsent} onChange={event => setSetting('recordingConsent', event.target.checked)} disabled={listening} /> I consent to record fictional care instructions with the browser microphone.</label>
          <div className={styles.actions}>
            <button className="button secondary" type="button" disabled={!state.settings.recordingConsent} onClick={dictateInBrowser}>{listening ? 'Finish dictation' : 'Dictate replacement in browser'}</button>
          </div>
          {voiceStatus && <p role="status" className={styles.notice}>{voiceStatus}</p>}
        </div>}
        <details className={styles.translations}>
          <summary>Review localized instructions</summary>
          <p>Enter clinician-approved wording for this version after editing the source instruction.</p>
          {pilot && <>
            <p>Drafting sends the fictional instruction to Google Translate.</p>
            <button className="button secondary" type="button" disabled={translating || !form.instruction.trim() || Boolean(form.translations?.ta)} onClick={() => void draftTamil()}>
              {translating ? 'Drafting Tamil…' : 'Draft Tamil with Google Translate'}
            </button>
            {translationStatus && <p role="status">{translationStatus}</p>}
          </>}
          {translationFields.map(({ key, label }) => <label className={styles.field} key={key}>{label}<textarea value={form.translations?.[key] ?? ''} rows={2} maxLength={2500} onChange={event => {
            const translations = { ...form.translations };
            if (event.target.value.trim()) translations[key] = event.target.value;
            else delete translations[key];
            update({ translations });
          }} /></label>)}
        </details>
        {missing.length > 0 && <p className={styles.notice}>Complete the missing {missing.join(', ')}.</p>}
        {requiresConfirmation && <label className={styles.check}><input type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} disabled={missing.length > 0 || translating} /> {changedTamilWording ? 'I checked the Tamil wording and its details against the original instruction.' : requiresCriticalConfirmation ? 'I reviewed the instruction and confirmed its critical details against the source.' : 'I reviewed this wording against the source.'}</label>}
        <div className={styles.actions}>
          <button className="button primary" type="submit" disabled={listening || translating || missing.length > 0 || (requiresConfirmation && !confirmed)}><CheckCircle2 size={17} /> Save reviewed instruction</button>
          <button type="button" className="button secondary" onClick={onClose}>Cancel</button>
          {onDelete && <button type="button" className={styles.deleteButton} onClick={() => confirmDelete ? onDelete() : setConfirmDelete(true)}>{confirmDelete ? 'Confirm removal' : 'Remove entry'}</button>}
        </div>
      </form>
    </section>
  );
}

export default function CarePlan({ openInstruction }: { openInstruction: (itemId: string) => void }) {
  const { state, role, openRevision, updateDraftItem, removeDraftItem, importSource, resolveDiscrepancy, publishDraft, pilot } = useCareRelay();
  const [importing, setImporting] = useState(false);
  const [editing, setEditing] = useState<CareItem | null>(null);
  const [approved, setApproved] = useState(false);
  const [notice, setNotice] = useState('');
  const [sourceId, setSourceId] = useState('');
  const editor = useRef<HTMLDivElement>(null);
  const canEdit = role === 'clinician';
  const draft = canEdit ? state.draft : null;
  const plan = draft ?? state.plan;
  const conflicts = state.discrepancies.filter(issue => issue.type === 'source-conflict' && issue.status === 'open');
  const blockers = draft ? getDraftBlockers(state) : [];
  const source = plan.sourceRefs.find(value => value.id === sourceId);

  useEffect(() => {
    if (editing || importing) editor.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [editing, importing]);

  function startEditing(item: CareItem) {
    setImporting(false);
    setEditing(item);
    setApproved(false);
  }

  function addInstruction() {
    startEditing({ id: localId('item'), kind: 'medication', title: '', instruction: '', sourceRefs: [] });
  }

  async function saveItem(item: CareItem, resolved: string[]) {
    if (pilot?.pending || await updateDraftItem(item) === false) return;
    for (const issue of resolved) await resolveDiscrepancy(issue);
    setEditing(null);
    setApproved(false);
    setNotice('Reviewed instruction saved to the draft.');
  }

  async function approve() {
    if (!approved || blockers.length || pilot?.pending) return;
    if (await publishDraft()) {
      setApproved(false);
      setNotice('Care plan approved and shared.');
    }
  }

  return (
    <div className={styles.page}>
      <PageHeading title={canEdit ? "Care plan verification" : "My care plan"}
        description={canEdit ? "Compare sources before approving instructions." : "View the approved instructions for your recovery."}
        action={canEdit && <Button variant="outline" onClick={() => { setEditing(null); setImporting(true); setApproved(false); }}><Upload />Import source</Button>} />

      {notice && <p className={styles.status} role="status">{notice}</p>}
      <div ref={editor} className={styles.editorAnchor}>
        {canEdit && importing && <ImportSource onClose={() => setImporting(false)} onImport={async (source, items) => {
          if (await importSource(source, items) === false) return false;
          setApproved(false);
          setNotice(items.length ? `Imported ${items.length} draft ${items.length === 1 ? 'instruction' : 'instructions'} for clinician review.` : 'Source saved. No instructions could be reliably extracted. Use Add instruction to enter them from the source.');
          return true;
        }} />}
        {canEdit && editing && <EditItem key={editing.id} item={editing} issues={conflicts.filter(issue => issue.itemId === editing.id)} onSave={saveItem} onClose={() => setEditing(null)} onDelete={plan.items.some(item => item.id === editing.id) ? async () => { if (await removeDraftItem(editing.id) === false) return; setEditing(null); setApproved(false); setNotice('Instruction removed from the draft.'); } : undefined} />}
      </div>

      <div className={canEdit ? styles.layout : styles.stack}>
        <div className={styles.stack}>
          {draft && conflicts.map(issue => <section className={styles.conflict} key={issue.id}>
            <div className={styles.conflictHeading}><AlertTriangle size={21} /><div><h2>{issue.title}</h2><p>{issue.description}</p></div></div>
            <div className={styles.citationGrid}>{issue.sources.map((source, index) => <div className={styles.citation} key={`${source.id}-${index}`}>
              <span>{source.label}{source.locator ? ` · ${source.locator}` : ''}</span><q>{source.quote}</q>
            </div>)}</div>
            {draft.items.find(item => item.id === issue.itemId) ? <button className="button secondary" type="button" onClick={() => {
              const item = draft.items.find(item => item.id === issue.itemId);
              if (item) startEditing(item);
            }}><Pencil size={15} /> Review conflict</button> : null}
          </section>)}
          <Card className={styles.box} aria-labelledby="care-items-heading">
            <div className={styles.boxHeading}>
              <div><h2 id="care-items-heading">Plan instructions</h2><p>{draft ? 'Clinician review is required before patients can use this draft.' : plan.status === 'draft' ? 'The care plan is awaiting clinician verification.' : 'Instructions approved by the clinician.'}</p></div>
              {draft && <button className="button secondary" type="button" onClick={addInstruction}><Plus size={17} /> Add instruction</button>}
            </div>
            {canEdit || plan.status !== 'draft' ? <ul className={styles.items}>
              {plan.items.map(item => {
                const Icon = itemIcons[item.kind];
                const label = CARE_KINDS.find(kind => kind.value === item.kind)?.label;
                const missing = missingFields(item);
                const flagged = item.review || missing.length > 0 || conflicts.some(issue => issue.itemId === item.id);
                return <li key={item.id} className={styles.item}>
                  <span className={styles.itemIcon}><Icon size={19} /></span>
                  <div className={styles.itemBody}>
                    <div className={styles.itemLabel}>{label}{canEdit && flagged && <span className={styles.reviewBadge}>{missing.length ? `Missing ${missing.join(', ')}` : 'Needs review'}</span>}</div>
                    <h3>{item.title || 'Untitled instruction'}</h3>
                    <p>{item.instruction}</p>
                    {(item.dosage || item.timing || item.date) && <p className={styles.itemDetails}>{[item.dosage, displayDate(item.date), item.timing].filter(Boolean).join(' · ')}</p>}
                    {canEdit && item.sourceRefs.length > 0 && <details className={styles.citations}><summary>{item.sourceRefs.length === 1 ? 'View source citation' : `View ${item.sourceRefs.length} source citations`}</summary>
                      {item.sourceRefs.map((source, index) => <div className={styles.citation} key={`${source.id}-${index}`}><span>{source.label}{source.locator ? ` · ${source.locator}` : ''}</span><q>{source.quote}</q></div>)}
                    </details>}
                  </div>
                  {draft && <Button variant="outline" size="icon" aria-label={`Edit ${item.title || 'instruction'}`} onClick={() => startEditing(item)}><Pencil /></Button>}
                  {!canEdit && <Button variant="ghost" size="icon" aria-label={`Open audio controls for ${item.title}`} onClick={() => openInstruction(item.id)}><Volume2 /></Button>}
                </li>;
              })}
              {plan.items.length === 0 && <li className={styles.empty}>Add a source or enter the first plan instruction.</li>}
            </ul> : null}
          </Card>
        </div>

        {canEdit && <aside className={styles.stack} aria-label="Plan verification and sources">
          <Card className={`${styles.box} ${styles.verification}`}>
            <div className={styles.verifyIcon}><ShieldCheck size={22} /></div>
            <h2>Plan verification</h2>
            <div className={styles.version}><GitBranch size={16} /><strong>{draft || plan.status === 'draft' ? 'Draft' : plan.status === 'updated' ? `Updated v${plan.version}` : `Verified v${plan.version}`}</strong>{draft && state.plan.status !== 'draft' && <span>For v{state.plan.version + 1}</span>}</div>
            {draft ? <>
              <p>{state.plan.status === 'draft' ? 'Approval activates this plan for patients and caregivers.' : 'Publishing the revision shares the new version and reopens affected teach-backs.'}</p>
              {blockers.length > 0 && <ul className={styles.blockers}>{blockers.map((message, index) => <li key={`${message}-${index}`}>{message}</li>)}</ul>}
              <label className={styles.check}><input type="checkbox" checked={approved} onChange={event => setApproved(event.target.checked)} disabled={blockers.length > 0 || Boolean(editing) || importing} /> I verified the medications, dosages, dates, and guidance in this draft.</label>
              <Button type="button" disabled={!approved || blockers.length > 0 || Boolean(editing) || importing || pilot?.pending} onClick={approve}><ShieldCheck />{state.plan.status === 'draft' ? 'Approve and activate' : `Approve updated v${state.plan.version + 1}`}</Button>
            </> : canEdit ? <>
              <p>The current version is shared with the care team.</p>
              <Button type="button" disabled={pilot?.pending} onClick={async () => { if (await openRevision() === false) return; setApproved(false); setNotice('Revision opened. The current verified plan remains active during review.'); }}><Pencil />Start revision</Button>
            </> : <p>{plan.status === 'draft' ? 'The clinician must approve this plan before it can be shared.' : 'You can review this version with your care team.'}</p>}
          </Card>

          {canEdit && <section className={`panel ${styles.box}`} aria-labelledby="care-sources-heading">
            <div className={styles.boxHeading}><div><h2 id="care-sources-heading">Source documents</h2><p>Original text for comparison</p></div></div>
            <div className={styles.sources}>{plan.sourceRefs.map(source => <button key={source.id} type="button" className={styles.source} aria-expanded={sourceId === source.id} onClick={() => setSourceId(sourceId === source.id ? '' : source.id)}>
              <span className={styles.sourceIcon}><FileText size={18} /></span><span><strong>{source.label}</strong><small>{source.kind === 'transcript' ? 'Consultation transcript' : source.kind === 'discharge' ? 'Written discharge instructions' : 'Clinician review'}</small></span>
            </button>)}</div>
            {source && <div className={styles.sourceText}><strong>{source.label}</strong><p>{source.quote}</p></div>}
            {plan.sourceRefs.length === 0 && <p className={styles.empty}>No source documents have been added.</p>}
          </section>}
        </aside>}
      </div>
    </div>
  );
}
