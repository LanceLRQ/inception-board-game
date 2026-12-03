import { useState } from 'react';
import { MessageCircle } from 'lucide-react';
import type { MatchController } from '../controllerTypes';
import { DesktopDock } from '../desktop/DesktopDock';
import { ChatSheet } from './ChatSheet';

export function MobileDock({ controller }: { controller: MatchController }) {
  const [chatOpen, setChatOpen] = useState(false);
  return (
    <>
      <DesktopDock
        controller={controller}
        tools={
          controller.chat.available && (
            <button
              type="button"
              className="grid size-11 shrink-0 place-items-center rounded-md text-dim hover:text-foreground"
              aria-label="聊天"
              onClick={() => setChatOpen(true)}
            >
              <MessageCircle size={18} aria-hidden />
            </button>
          )
        }
      />
      <ChatSheet open={chatOpen} onOpenChange={setChatOpen} controller={controller} />
    </>
  );
}
