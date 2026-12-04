// STUB — owned by lane A.
import { err, type Env } from './env'
export async function handleLibrary(_req: Request, _env: Env, _ctx: ExecutionContext): Promise<Response> { return err(501, 'todo') }
export async function handleStream(_req: Request, _env: Env, _ctx: ExecutionContext): Promise<Response> { return err(501, 'todo') }
export async function handleSubs(_req: Request, _env: Env): Promise<Response> { return err(501, 'todo') }
