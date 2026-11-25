// Proves the invitation accept page routes signed-out invitees to sign-up/sign-in with a way back,
// and lets a signed-in invitee accept only an invitation that is pending for their own account.
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { navigate, useSession, listMyInvitations, accept, setActive, reject, twoFactorGate } = vi.hoisted(() => ({
  navigate: vi.fn(),
  useSession: vi.fn(),
  listMyInvitations: vi.fn(),
  accept: vi.fn(),
  setActive: vi.fn(),
  reject: vi.fn(),
  twoFactorGate: vi.fn(),
}));

let search: { email?: string } = {};

vi.mock('@repo/auth/client', () => ({
  useSession: () => useSession(),
  signOut: vi.fn(),
}));

vi.mock('@tanstack/react-router', () => ({
  createFileRoute: () => (options: object) => ({
    ...options,
    useParams: () => ({ invitationId: 'inv_1' }),
    useSearch: () => search,
  }),
  useNavigate: () => navigate,
  Navigate: ({ to, search: target }: { to: string; search?: object }) => (
    <div data-testid="navigate" data-to={to} data-search={JSON.stringify(target ?? {})} />
  ),
  Link: ({ children, to, search: target }: { children: React.ReactNode; to: string; search?: object }) => (
    <a href={to} data-search={JSON.stringify(target ?? {})}>
      {children}
    </a>
  ),
}));

vi.mock('~/hooks/use-requires-two-factor-setup', () => ({
  useRequiresTwoFactorSetup: () => twoFactorGate(),
}));

vi.mock('~/lib/api', () => ({
  tsr: {
    useQueryClient: () => ({ refetchQueries: vi.fn(), invalidateQueries: vi.fn(), clear: vi.fn() }),
    listMyInvitations: { useQuery: (options: unknown) => listMyInvitations(options) },
    acceptMyInvitation: { useMutation: () => ({ mutateAsync: accept }) },
    setActiveOrganization: { useMutation: () => ({ mutateAsync: setActive }) },
    rejectMyInvitation: { useMutation: () => ({ mutateAsync: reject }) },
  },
}));

import { AcceptInvitationPage } from './accept-invitation.$invitationId';

const signedIn = (email: string) => ({
  data: { user: { id: 'u1', email } },
  isPending: false,
  refetch: vi.fn(),
});

const invitationsResponse = (ids: string[]) => ({
  isPending: false,
  data: {
    status: 200,
    body: {
      data: ids.map((id) => ({ id, organizationId: 'org_1', organizationName: 'Acme', role: 'Admin' })),
    },
  },
});

describe('AcceptInvitationPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    search = {};
    twoFactorGate.mockReturnValue({ requiresSetup: false, isPending: false });
    listMyInvitations.mockReturnValue(invitationsResponse([]));
    accept.mockResolvedValue({ status: 200 });
    setActive.mockResolvedValue({ status: 200 });
    reject.mockResolvedValue({ status: 200 });
  });

  it('sends a signed-out invitee to sign-up and sign-in with the invited email and a way back', () => {
    search = { email: 'new@example.com' };
    useSession.mockReturnValue({ data: null, isPending: false, refetch: vi.fn() });

    render(<AcceptInvitationPage />);

    const expected = JSON.stringify({ redirect: '/accept-invitation/inv_1', email: 'new@example.com' });
    const signUp = screen.getByRole('link', { name: 'Create account' });
    expect(signUp.getAttribute('href')).toBe('/auth/signup');
    expect(signUp.getAttribute('data-search')).toBe(expected);
    const signIn = screen.getByRole('link', { name: 'I already have an account' });
    expect(signIn.getAttribute('href')).toBe('/auth/login');
    expect(signIn.getAttribute('data-search')).toBe(expected);
    expect(listMyInvitations).toHaveBeenCalledWith(expect.objectContaining({ enabled: false }));
  });

  it('routes an invitee without two-factor to setup and back', () => {
    useSession.mockReturnValue(signedIn('new@example.com'));
    twoFactorGate.mockReturnValue({ requiresSetup: true, isPending: false });

    render(<AcceptInvitationPage />);

    const target = screen.getByTestId('navigate');
    expect(target.getAttribute('data-to')).toBe('/auth/setup-two-factor');
    expect(target.getAttribute('data-search')).toBe(JSON.stringify({ redirect: '/accept-invitation/inv_1' }));
  });

  it('accepts the pending invitation, activates its organization and enters the app', async () => {
    useSession.mockReturnValue(signedIn('new@example.com'));
    listMyInvitations.mockReturnValue(invitationsResponse(['inv_other', 'inv_1']));

    render(<AcceptInvitationPage />);
    expect(screen.getByText('Join Acme')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Accept invitation' }));

    await waitFor(() => expect(navigate).toHaveBeenCalledWith({ to: '/' }));
    expect(accept).toHaveBeenCalledWith({ params: { invitationId: 'inv_1' }, body: {} });
    expect(setActive).toHaveBeenCalledWith({ params: { id: 'org_1' }, body: {} });
  });

  it('declines the pending invitation', async () => {
    useSession.mockReturnValue(signedIn('new@example.com'));
    listMyInvitations.mockReturnValue(invitationsResponse(['inv_1']));

    render(<AcceptInvitationPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Decline' }));

    await waitFor(() => expect(reject).toHaveBeenCalledWith({ params: { invitationId: 'inv_1' }, body: {} }));
    expect(accept).not.toHaveBeenCalled();
  });

  it('explains an invitation that is no longer pending', () => {
    search = { email: 'New@Example.com' };
    useSession.mockReturnValue(signedIn('new@example.com'));
    listMyInvitations.mockReturnValue(invitationsResponse(['inv_other']));

    render(<AcceptInvitationPage />);

    expect(screen.getByText('Invitation unavailable')).toBeTruthy();
    expect(screen.getByText(/no pending invitation at this link for new@example\.com/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Use a different account' })).toBeTruthy();
  });

  it('tells an invitee signed in to another account to switch accounts', () => {
    search = { email: 'new@example.com' };
    useSession.mockReturnValue(signedIn('other@example.com'));

    render(<AcceptInvitationPage />);

    expect(screen.getByText('This invitation is for a different account')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeTruthy();
  });
});
