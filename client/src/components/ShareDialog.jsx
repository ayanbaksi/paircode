import { CopyField, Modal } from './ui.jsx';

export function ShareDialog({ roomId, roomKey, mode, onClose }) {
  const origin = window.location.origin;
  return (
    <Modal title={mode === 'practice' ? 'Your practice room' : 'Invite people'} onClose={onClose}>
      <div className="share">
        {mode === 'interview' && <CopyField label="Candidate link" value={`${origin}/r/${roomId}`} hint="Send this to the candidate. It opens the editor, tests, timer and chat." />}
        <CopyField
          label={mode === 'practice' ? 'Your link (keep it private)' : 'Interviewer link (keep it private)'}
          value={`${origin}/r/${roomId}#key=${roomKey}`}
          hint="Anyone with this link sees your notes, the scorecard and hidden tests, and can end the session. This browser already remembers it."
        />
      </div>
    </Modal>
  );
}
