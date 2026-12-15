'use client';

import { useRef } from 'react';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/confirm-dialog';

export interface Approval {
  id: string;
  description: string;
}

export function ActionApproval({ runId, approval }: { runId: string; approval: Approval }) {
  const sending = useRef(false);
  async function decide(approved: boolean) {
    if (sending.current) return;
    sending.current = true;
    try {
      const response = await fetch(`/api/v1/runs/${runId}/respond`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ approvalId: approval.id, approved }),
      });
      if (!response.ok) throw new Error('Decision rejected');
    } catch {
      toast.error('Could not submit your decision. Check the run and try again.');
    } finally {
      sending.current = false;
    }
  }
  return (
    <ConfirmDialog
      title="Allow this browser action?"
      description={approval.description}
      confirmLabel="Allow once"
      cancelLabel="Stop run"
      onConfirm={() => void decide(true)}
      onCancel={() => void decide(false)}
    />
  );
}
