import { ipcMain, type IpcMainInvokeEvent } from 'electron'
import { IPC_CHANNELS, type IpcChannel, type IpcRequest, type IpcResponse } from '../../shared/ipc'
import { encodeScmErrorMessage } from '../../shared/scm-errors'
import { isScmError } from '../scm/errors'
import { payloadValidators } from './validators'

/** `event` is for handlers that need the calling window (native dialogs); most ignore it. */
type Handler<C extends IpcChannel> = (
  req: IpcRequest<C>,
  event: IpcMainInvokeEvent,
) => Promise<IpcResponse<C>> | IpcResponse<C>

const registeredChannels = new Set<IpcChannel>()

/** `MINERVA_PERF_IPC=1`: log each call's channel and duration (performance work, see docs/perf-2026-12.md). */
const perfIpc = process.env.MINERVA_PERF_IPC === '1'

/**
 * Envuelve `ipcMain.handle` con:
 * - validación de que el canal es uno declarado en el contrato IPC.
 * - validación mínima de la forma del payload en runtime.
 * - captura de errores del handler, relanzados con un mensaje limpio (sin stack
 *   interno de main, que no debe llegar al renderer). An `ScmError` keeps its
 *   typed code across IPC as a `[SCM:CODE]` message prefix (Electron strips
 *   custom error props); the renderer decodes it with `shared/scm-errors.ts`.
 */
export function handle<C extends IpcChannel>(channel: C, handler: Handler<C>): void {
  if (!(IPC_CHANNELS as readonly string[]).includes(channel)) {
    throw new Error('IPC channel not declared in the contract: ' + channel)
  }
  if (registeredChannels.has(channel)) {
    throw new Error('IPC channel already registered: ' + channel)
  }
  registeredChannels.add(channel)

  ipcMain.handle(channel, async (event, payload: unknown) => {
    // Validación profunda por canal (`./validators.ts`): forma exacta del
    // payload esperado por ese canal en particular, no solo "es un objeto".
    // El mensaje de error es genérico a propósito — nunca describe qué campo
    // falló ni el valor recibido, para no filtrar detalles internos al renderer.
    if (!payloadValidators[channel](payload)) {
      throw new Error('Invalid payload for channel "' + channel + '"')
    }
    const started = perfIpc ? performance.now() : 0
    try {
      return await handler(payload as IpcRequest<C>, event)
    } catch (error) {
      const raw = error instanceof Error ? error.message : String(error)
      const message = isScmError(error) ? encodeScmErrorMessage(error.code, raw) : raw
      // Se preserva `cause` para no perder el error original en herramientas de
      // diagnóstico locales, pero solo `message` viaja al renderer via IPC (el
      // stack interno de main no debe cruzar la frontera de seguridad).
      throw new Error(message, { cause: error })
    } finally {
      // Channel name and duration only, never the payload (it can carry PR content).
      if (perfIpc)
        console.log('[perf-ipc] ' + channel + ' ' + (performance.now() - started).toFixed(1) + 'ms')
    }
  })
}
