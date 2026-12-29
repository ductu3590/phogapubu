import { vi } from 'vitest'

type Reply = { data: unknown; error: { code?: string; message: string } | null }

/** Client Supabase giả cho các bài kiểm "nghe thay đổi của quán": con trỏ luôn trả được, tin do bài kiểm tự bắn. */
export function fakeChangesClient(answers: Record<string, (args: Record<string, unknown>) => Reply | Promise<Reply>> = {}) {
  const handlers: ((message: { payload: unknown }) => void)[] = []
  const statuses: ((status: string) => void)[] = []
  let seq = 0
  const channel = {
    on: (_type: string, _filter: unknown, handler: (message: { payload: unknown }) => void) => { handlers.push(handler); return channel },
    subscribe: (listener: (status: string) => void) => { statuses.push(listener); return channel },
  }
  const rpc = vi.fn(async (name: string, args: Record<string, unknown>): Promise<Reply> => {
    if (name === 'pos_changes_since') {
      return { data: { cursor: { x: '1', at: 'x' }, reload: !args.p_cursor, changes: [] }, error: null }
    }
    const answer = answers[name]
    if (!answer) throw new Error(`bài kiểm chưa khai RPC ${name}`)
    return answer(args)
  })
  const client = { realtime: { setAuth: async () => {} }, rpc, channel: vi.fn(() => channel), removeChannel: vi.fn(async () => 'ok') }
  return {
    client: client as never,
    raw: client,
    /** Các lượt gọi một RPC, kèm tham số. */
    calls: (name: string) => rpc.mock.calls.filter(([n]) => n === name).map(([, args]) => args),
    change: (topic: string, key = '0') => handlers.forEach((h) => h({ payload: { i: ++seq, t: topic, k: key } })),
    status: (value: string) => statuses.forEach((s) => s(value)),
  }
}
