import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../lib/api.js';
import { getClientId, getName, resolveKey, setName as storeName } from '../lib/storage.js';
import { useLayout, useRoom } from '../lib/useRoom.js';
import { LANGUAGE_LABEL } from '../lib/format.js';
import { CodeEditor } from '../editor/CodeEditor.jsx';
import { Difficulty, Kbd, Logo, Modal, MOD, ThemeToggle, Toast } from '../components/ui.jsx';
import { Timer } from '../components/Timer.jsx';
import { Presence } from '../components/Presence.jsx';
import { ChatPanel } from '../components/ChatPanel.jsx';
import { NotesPanel } from '../components/NotesPanel.jsx';
import { ScorecardPanel } from '../components/ScorecardPanel.jsx';
import { ResultsPanel } from '../components/ResultsPanel.jsx';
import { ProblemPanel } from '../components/ProblemPanel.jsx';
import { ProblemDialog } from '../components/ProblemDialog.jsx';
import { ShareDialog } from '../components/ShareDialog.jsx';
import Whiteboard from '../components/Whiteboard.jsx';
import { BOARD_FIELD } from '../../../shared/board.js';
import NotFound from './NotFound.jsx';

export default function RoomPage() {
  const { id } = useParams();
  const key = useMemo(() => resolveKey(id), [id]);
  const [info, setInfo] = useState(null);
  const [joined, setJoined] = useState(false);
  const [name, setNameState] = useState(getName);

  useEffect(() => {
    document.title = 'Room | PairCode';
    api('GET', `/rooms/${id}`, { key }).then(setInfo, (e) => setInfo({ error: e.status === 404 ? 'not_found' : e.message }));
  }, [id, key]);

  if (info?.error === 'not_found') return <NotFound what="room" />;
  if (info?.error) return <Screen title="Can't open this room" text={info.error} />;
  if (!info) return <Screen title="Opening the room…" spinner />;
  if (info.role === 'interviewer') return <RoomView roomId={id} roomKey={key} name={undefined} />;
  // The public demo room is open to look around in, so nobody has to type a name first.
  if (!joined && !info.room.isDemo)
    return (
      <JoinGate
        info={info.room}
        name={name}
        onJoin={(n) => {
          storeName(n);
          setNameState(n);
          setJoined(true);
        }}
      />
    );
  return <RoomView roomId={id} roomKey={null} name={name || 'Guest'} />;
}

export function Screen({ title, text, spinner, children }) {
  return (
    <div className="screen">
      <Logo />
      <div className="screen__body">
        {spinner && <span className="spinner spinner--big" aria-hidden="true" />}
        <h1>{title}</h1>
        {text && <p>{text}</p>}
        {children}
      </div>
    </div>
  );
}

function JoinGate({ info, name, onJoin }) {
  const [value, setValue] = useState(name);
  const ended = info.status === 'ended';
  return (
    <div className="screen">
      <Logo />
      <form
        className="screen__body join"
        onSubmit={(e) => {
          e.preventDefault();
          if (value.trim()) onJoin(value.trim().slice(0, 40));
        }}
      >
        <p className="join__eyebrow">{info.interviewerName} invited you to a coding session</p>
        <h1>{info.problemTitle}</h1>
        <p className="join__meta">
          <Difficulty level={info.difficulty} /> in {LANGUAGE_LABEL[info.language]}
        </p>
        {ended ? (
          <p>This session has ended. Thanks for taking part.</p>
        ) : (
          <>
            <label className="field">
              <span>Your name, as the interviewer will see it</span>
              <input value={value} onChange={(e) => setValue(e.target.value)} maxLength={40} autoFocus autoComplete="name" />
            </label>
            <button type="submit" className="btn btn--accent btn--big" disabled={!value.trim()}>
              Join the room
            </button>
            <p className="panel-hint">You'll share one editor: both of you see each other's cursor and edits as they happen. Your code runs in your own browser.</p>
          </>
        )}
      </form>
    </div>
  );
}

function RoomView({ roomId, roomKey, name }) {
  const clientId = useMemo(getClientId, []);
  const { client, state } = useRoom({ roomId, key: roomKey, name, clientId });
  const layout = useLayout();
  const navigate = useNavigate();
  const [sideTab, setSideTab] = useState(null);
  const [mobileTab, setMobileTab] = useState('code');
  const [dialog, setDialog] = useState(null);
  const [view, setView] = useState('code'); // what the middle pane shows: code | board
  const [boardNews, setBoardNews] = useState(false);
  const [seen, setSeen] = useState(0);

  const room = state?.room;
  const role = state?.role;
  const isInt = role === 'interviewer';
  const practice = room?.mode === 'practice';
  const ended = room?.status === 'ended';
  const offline = state?.connection !== 'live';
  const showPrivate = isInt && !practice;

  const sideTabs = useMemo(() => {
    const tabs = [];
    if (layout === 'medium') tabs.push({ id: 'problem', label: 'Problem' });
    tabs.push({ id: 'chat', label: 'Chat' });
    if (showPrivate) tabs.push({ id: 'notes', label: 'Notes' }, { id: 'score', label: 'Scorecard' });
    return tabs;
  }, [layout, showPrivate]);
  const activeSide = sideTabs.some((t) => t.id === sideTab) ? sideTab : sideTabs[0]?.id;

  const mobileTabs = useMemo(() => {
    const tabs = [
      { id: 'problem', label: 'Problem' },
      { id: 'code', label: 'Code' },
      { id: 'board', label: 'Board' },
      { id: 'tests', label: 'Tests' },
      { id: 'chat', label: 'Chat' },
    ];
    if (showPrivate) tabs.push({ id: 'notes', label: 'Notes' }, { id: 'score', label: 'Score' });
    return tabs;
  }, [showPrivate]);

  // Unread chat: messages from other people that arrived while the chat was out of view.
  const messages = state?.messages ?? [];
  const chatVisible = layout === 'narrow' ? mobileTab === 'chat' : activeSide === 'chat';
  useEffect(() => {
    if (chatVisible) setSeen(messages.length);
  }, [chatVisible, messages.length]);
  const unread = messages.slice(seen).filter((m) => m.kind === 'chat' && m.author !== state?.name).length;

  // A dot on the Whiteboard tab when the other person draws while you look at the code.
  const showBoard = layout === 'narrow' ? mobileTab === 'board' : view === 'board';
  const boardShown = useRef(showBoard);
  boardShown.current = showBoard;
  useEffect(() => {
    if (showBoard) setBoardNews(false);
  }, [showBoard]);
  useEffect(() => {
    if (!client) return undefined;
    const map = client.doc.getMap(BOARD_FIELD);
    const on = (_e, tr) => tr.origin === 'server' && !boardShown.current && setBoardNews(map.size > 0);
    map.observe(on);
    return () => map.unobserve(on);
  }, [client]);

  // Results arrive: on a phone, jump to the Tests tab when you ran them yourself.
  const lastRunId = state?.runs.at(-1)?.id;
  const ranHere = useRef(false);
  useEffect(() => {
    if (lastRunId && ranHere.current && layout === 'narrow') setMobileTab('tests');
    ranHere.current = false;
  }, [lastRunId, layout]);

  const run = useCallback(
    (kind) => {
      if (!client || ended) return;
      ranHere.current = true;
      client.runTests(kind);
    },
    [client, ended],
  );

  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== 'Enter' || !(e.metaKey || e.ctrlKey)) return;
      e.preventDefault();
      run(e.shiftKey ? 'submit' : 'run');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [run]);

  useEffect(() => {
    if (room) document.title = `${room.problem.title} | PairCode`;
  }, [room?.problem.title]);

  const clearNotice = useCallback(() => client?.clearNotice(), [client]);

  if (!state || (!state.synced && state.connection !== 'error')) return <Screen title="Joining the room…" spinner />;
  if (state.connection === 'error') {
    if (state.error === 'not_found') return <NotFound what="room" />;
    return <Screen title="Can't join this room" text={state.error} />;
  }

  const busy = Boolean(state.localRun);
  const startedAt = room.startedAt ?? room.createdAt;

  const problemPane = (
    <ProblemPanel room={room} role={role} canChange={isInt && !ended && !room.isDemo} onChangeProblem={() => setDialog('problem')} />
  );
  const panels = {
    chat: <ChatPanel messages={messages} myName={state.name} onSend={(t) => client.sendChat(t)} disabled={offline} />,
    notes: showPrivate && <NotesPanel notes={state.notes} startedAt={startedAt} onAdd={(t) => client.addNote(t)} onDelete={(nid) => client.deleteNote(nid).catch(() => {})} disabled={offline} />,
    score: showPrivate && <ScorecardPanel scorecard={state.scorecard} onSave={(c) => client.saveScorecard(c)} disabled={offline} />,
    problem: problemPane,
  };

  const narrow = layout === 'narrow';
  const showProblemPane = layout === 'wide' || (narrow && mobileTab === 'problem');
  const sideContent = narrow ? (['chat', 'notes', 'score'].includes(mobileTab) ? mobileTab : null) : activeSide;

  return (
    <div className={`room room--${layout} room--${role}`}>
      {offline && (
        <div className="banner banner--offline" role="status">
          <span className="pulse" aria-hidden="true" />
          Connection lost. Reconnecting… Your edits are kept and will sync when you're back.
        </div>
      )}
      {ended && (
        <div className="banner banner--ended" role="status">
          {isInt ? 'This session has ended. The code is read-only.' : 'The interviewer ended the session. Thanks for taking part! The code is read-only now.'}
          {isInt && (
            <Link className="btn btn--small btn--accent" to={`/r/${roomId}/report`}>
              Open the report
            </Link>
          )}
        </div>
      )}

      <header className="topbar">
        <Logo />
        <div className="topbar__problem">
          <span className="topbar__title">{room.problem.title}</span>
          <Difficulty level={room.problem.difficulty} />
          <span className="topbar__lang">{LANGUAGE_LABEL[room.language]}</span>
          {practice && <span className="tag tag--practice">Practice</span>}
          {room.isDemo && <span className="tag">Demo</span>}
        </div>
        <Presence people={state.presence} />
        <Timer timer={room.timer} now={() => client.now()} canControl={isInt && !ended} disabled={offline} onControl={(a, m) => client.timer(a, m).catch((e) => client.set({ notice: { text: e.message } }))} />
        <div className="topbar__actions">
          {isInt && (
            <button type="button" className="btn btn--small" onClick={() => setDialog('share')}>
              {practice ? 'Link' : 'Invite'}
            </button>
          )}
          <ThemeToggle />
          {isInt && !ended && !room.isDemo && (
            <button type="button" className="btn btn--small btn--danger" onClick={() => setDialog('end')}>
              {practice ? 'Finish' : 'End session'}
            </button>
          )}
        </div>
      </header>

      <div className="room__body" data-tab={narrow ? mobileTab : undefined}>
        {showProblemPane && <aside className="pane pane--problem">{problemPane}</aside>}
        <main className={`pane pane--editor ${narrow && !['code', 'tests', 'board'].includes(mobileTab) ? 'is-hidden' : ''}`}>
          <div className={`editor-wrap ${narrow && mobileTab === 'tests' ? 'is-hidden' : ''}`}>
            <div className="toolbar">
              {!narrow && (
                <div className="viewtabs" role="tablist" aria-label="Shared workspace">
                  <button type="button" role="tab" aria-selected={!showBoard} onClick={() => setView('code')} data-view="code">
                    solution.{room.language === 'python' ? 'py' : 'js'}
                  </button>
                  <button type="button" role="tab" aria-selected={showBoard} onClick={() => setView('board')} data-view="board">
                    Whiteboard
                    {boardNews && <span className="viewtabs__dot" role="img" aria-label="new drawing" />}
                  </button>
                </div>
              )}
              <span className="toolbar__file">
                <span className="toolbar__shared">{state.presence.length > 1 ? `shared with ${state.presence.length - 1} other${state.presence.length > 2 ? 's' : ''}` : 'waiting for others'}</span>
              </span>
              <div className="toolbar__run">
                <button type="button" className="btn btn--small" onClick={() => run('run')} disabled={busy || ended || offline} title={`Run the sample tests (${MOD}+Enter)`}>
                  Run <Kbd>{MOD}+↵</Kbd>
                </button>
                <button type="button" className="btn btn--small btn--accent" onClick={() => run('submit')} disabled={busy || ended || offline} title={`Run samples and hidden tests (${MOD}+Shift+Enter)`}>
                  Submit <Kbd>{MOD}+⇧+↵</Kbd>
                </button>
              </div>
            </div>
            <div className={`view ${showBoard ? 'is-hidden' : ''}`}>
              <CodeEditor client={client} language={room.language} readOnly={ended} onRun={() => run('run')} onSubmit={() => run('submit')} />
            </div>
            {showBoard && <Whiteboard client={client} readOnly={ended} seat={role} />}
          </div>
          <div className={`results-wrap ${showBoard || (narrow && mobileTab === 'code') ? 'is-hidden' : ''}`}>
            <ResultsPanel runs={state.runs} room={room} role={role} localRun={state.localRun} remoteRun={state.remoteRun} />
          </div>
        </main>
        {sideContent && (
          <aside className="pane pane--side">
            {!narrow && (
              <nav className="tabs" aria-label="Side panel">
                {sideTabs.map((t) => (
                  <button key={t.id} type="button" className={activeSide === t.id ? 'is-on' : ''} onClick={() => setSideTab(t.id)} aria-pressed={activeSide === t.id}>
                    {t.label}
                    {t.id === 'chat' && unread > 0 && <span className="badge">{unread}</span>}
                  </button>
                ))}
              </nav>
            )}
            <div className="pane__scroll">{panels[sideContent]}</div>
          </aside>
        )}
      </div>

      {narrow && (
        <nav className="tabbar" aria-label="Room sections">
          {mobileTabs.map((t) => (
            <button key={t.id} type="button" className={mobileTab === t.id ? 'is-on' : ''} onClick={() => setMobileTab(t.id)} aria-pressed={mobileTab === t.id}>
              {t.label}
              {t.id === 'chat' && unread > 0 && <span className="badge">{unread}</span>}
              {t.id === 'board' && boardNews && <span className="viewtabs__dot" role="img" aria-label="new drawing" />}
              {t.id === 'tests' && (state.localRun || state.remoteRun) && <span className="spinner spinner--tiny" aria-hidden="true" />}
            </button>
          ))}
        </nav>
      )}

      <Toast notice={state.notice} onDone={clearNotice} />

      {dialog === 'problem' && (
        <ProblemDialog current={room.problem} language={room.language} onPick={(payload) => client.setProblem(payload)} onClose={() => setDialog(null)} />
      )}
      {dialog === 'share' && <ShareDialog roomId={roomId} roomKey={roomKey} mode={room.mode} onClose={() => setDialog(null)} />}
      {dialog === 'end' && (
        <EndDialog
          practice={practice}
          onClose={() => setDialog(null)}
          onEnd={async () => {
            await client.endSession();
            navigate(`/r/${roomId}/report`);
          }}
        />
      )}
    </div>
  );
}

function EndDialog({ practice, onClose, onEnd }) {
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  return (
    <Modal title={practice ? 'Finish this practice?' : 'End the session for everyone?'} onClose={onClose}>
      <p>The code becomes read-only, the timer stops and you'll go to the report with the replay, test history{practice ? '' : ', notes and scorecard'}.</p>
      {error && <p className="form-error">{error}</p>}
      <footer className="modal__foot">
        <button type="button" className="btn" onClick={onClose}>
          Keep going
        </button>
        <button
          type="button"
          className="btn btn--danger"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              await onEnd();
            } catch (err) {
              setError(err.message);
              setBusy(false);
            }
          }}
        >
          {practice ? 'Finish and see the report' : 'End and open the report'}
        </button>
      </footer>
    </Modal>
  );
}
