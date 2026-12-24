'use client';

/** The Office screens: the live Organizations cards (MA-DEC-040). */
import { PanelHead, Part } from './panel';
import { AuditCard, InvitesCard, MembersCard, PoliciesCard, WorkspaceCard } from './office-live';
import s from './settings.module.css';

export const officeTitle = (id: string) =>
  id === 'members' ? 'Members' : id === 'audit' ? 'Audit trail' : 'Workspace';

export function Office({ id }: { id: string }) {
  if (id === 'members')
    return (
      <>
        <PanelHead title="Members" text="Who belongs to the workspace and what they may do." />
        <Part title="Member list" className={s.cards}>
          <MembersCard />
        </Part>
        <Part title="Invitations" className={s.cards}>
          <InvitesCard />
        </Part>
        <Part title="Policies" className={s.cards}>
          <PoliciesCard />
        </Part>
      </>
    );
  if (id === 'audit')
    return (
      <>
        <PanelHead title="Audit trail" text="Changes made in the workspace." />
        <div className={s.cards}>
          <AuditCard />
        </div>
      </>
    );
  return (
    <>
      <PanelHead title="Workspace" text="The workspace of your Office account." />
      <div className={s.cards}>
        <WorkspaceCard />
      </div>
    </>
  );
}
