import { useEffect, useRef, useState } from 'react';
import type { ChatEntry } from '@spiel/shared';

export function ChatPanel({ chat, onSend, onClose }: { chat: ChatEntry[]; onSend: (text: string) => void; onClose: () => void }) {
  const [text, setText] = useState('');
  const boxRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    boxRef.current?.scrollTo(0, boxRef.current.scrollHeight);
  }, [chat]);
  return (
    <div className="chat-panel">
      <div className="chat-header">
        <span>Chat</span>
        <button className="btn btn-sm" onClick={onClose}>×</button>
      </div>
      <div className="chat-box" ref={boxRef}>
        {chat.map((c, i) => (
          <div key={i} className="chat-entry">
            <b>{c.from}:</b> {c.text}
          </div>
        ))}
      </div>
      <form
        className="chat-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (text.trim()) {
            onSend(text.trim());
            setText('');
          }
        }}
      >
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Nachricht…" />
        <button className="btn" type="submit">Senden</button>
      </form>
    </div>
  );
}
