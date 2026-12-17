import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RequestingOfficerContact } from '@/components/RequestingOfficerContact';

const mocks = vi.hoisted(() => ({
  userId: 'requesting-officer',
  from: vi.fn(), select: vi.fn(), eq: vi.fn(), maybeSingle: vi.fn(),
}));
vi.mock('@/lib/auth', () => ({ useAuth: () => ({ session: { user: { id: mocks.userId } } }) }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { from: mocks.from } }));

function openForm() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}><RequestingOfficerContact /></QueryClientProvider>);
}
beforeEach(() => {
  vi.clearAllMocks();
  mocks.from.mockReturnValue({ select: mocks.select });
  mocks.select.mockReturnValue({ eq: mocks.eq });
  mocks.eq.mockReturnValue({ maybeSingle: mocks.maybeSingle });
});
afterEach(cleanup);
describe('automatic requesting officer contact', () => {
  it('fills the linked officer phone and prevents manual contact entry', async () => {
    mocks.maybeSingle.mockResolvedValue({ data: { phone: ' 0770000123 ' }, error: null });
    openForm();
    await waitFor(() => expect(screen.getByLabelText('Requesting officer contact')).toHaveValue('0770000123'));
    expect(mocks.from).toHaveBeenCalledWith('officers');
    expect(mocks.select).toHaveBeenCalledWith('phone');
    expect(mocks.eq).toHaveBeenCalledWith('user_id', 'requesting-officer');
    expect(screen.getByLabelText('Requesting officer contact')).toHaveAttribute('readonly');
  });
  it('does not invent a contact when HR has no saved number', async () => {
    mocks.maybeSingle.mockResolvedValue({ data: { phone: null }, error: null });
    openForm();
    await screen.findByText('No contact number recorded. Ask HR to update your personnel record.');
    expect(screen.getByLabelText('Requesting officer contact')).toHaveValue('');
  });
  it('distinguishes a failed read from missing HR contact data', async () => {
    mocks.maybeSingle.mockResolvedValue({ data: null, error: new Error('Read failed') });
    openForm();
    await screen.findByText('Contact could not be loaded. Close and reopen the form to try again.');
    expect(screen.getByLabelText('Requesting officer contact')).toHaveValue('');
  });
});