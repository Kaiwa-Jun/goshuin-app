import { Linking } from 'react-native';
import { act, renderHook, waitFor } from '@testing-library/react-native';

import { useTsukimairiReminderSetting } from '@hooks/useTsukimairiReminderSetting';

const mockIsEnabled = jest.fn();
const mockPermission = jest.fn();
const mockAsked = jest.fn();
const mockRequest = jest.fn();
const mockSetPref = jest.fn();
jest.mock('@services/tsukimairiReminder', () => ({
  isReminderEnabled: () => mockIsEnabled(),
  getReminderPermission: () => mockPermission(),
  hasAskedReminderPermission: () => mockAsked(),
  requestReminderPermission: () => mockRequest(),
  setReminderPref: (on: boolean) => mockSetPref(on),
}));

beforeEach(() => {
  jest.clearAllMocks();
  mockIsEnabled.mockResolvedValue(false);
  mockPermission.mockResolvedValue('undetermined');
  mockAsked.mockResolvedValue(false);
  mockRequest.mockResolvedValue(true);
  mockSetPref.mockResolvedValue(undefined);
});

async function setup() {
  const r = renderHook(() => useTsukimairiReminderSetting());
  await waitFor(() => expect(r.result.current.permission).not.toBeNull());
  return r;
}

describe('useTsukimairiReminderSetting（#347）', () => {
  it('まだ聞いていなければ「知らせてもらう」を出す', async () => {
    const { result } = await setup();
    expect(result.current.shouldOffer).toBe(true);
  });

  it('アプリで一度聞いていれば（断られていても）もう出さない', async () => {
    mockAsked.mockResolvedValue(true);
    const { result } = await setup();
    expect(result.current.shouldOffer).toBe(false);
  });

  it('OS の許可がもう決まっていれば出さない', async () => {
    mockPermission.mockResolvedValue('granted');
    const { result } = await setup();
    expect(result.current.shouldOffer).toBe(false);
  });

  it('「知らせてもらう」で許可を聞き、読み直す', async () => {
    const { result } = await setup();
    mockIsEnabled.mockResolvedValue(true);
    mockPermission.mockResolvedValue('granted');
    await act(async () => {
      await result.current.enable();
    });
    expect(mockRequest).toHaveBeenCalled();
    expect(result.current.enabled).toBe(true);
  });

  it('スイッチを切る', async () => {
    mockPermission.mockResolvedValue('granted');
    mockIsEnabled.mockResolvedValue(true);
    const { result } = await setup();
    await act(async () => {
      await result.current.setEnabled(false);
    });
    expect(mockSetPref).toHaveBeenCalledWith(false);
  });

  it('断られた後にスイッチを入れると、iOS の設定を開く', async () => {
    mockPermission.mockResolvedValue('denied');
    const open = jest.spyOn(Linking, 'openSettings').mockResolvedValue(undefined);
    const { result } = await setup();
    await act(async () => {
      await result.current.setEnabled(true);
    });
    expect(open).toHaveBeenCalled();
    expect(mockRequest).not.toHaveBeenCalled();
  });

  it('まだ聞いていない人がスイッチを入れると、許可を聞く', async () => {
    const { result } = await setup();
    await act(async () => {
      await result.current.setEnabled(true);
    });
    expect(mockRequest).toHaveBeenCalled();
  });
});
