// STUB — owned by the emoji/chat/GIF lane. GET /api/gifs?q=&room=CODE → GifSearchRes (GIPHY proxy, key = env.GIPHY_KEY).
import { err, type Env } from './env'
export async function handleGifs(_req: Request, _env: Env): Promise<Response> { return err(501, 'todo') }
