import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { DeleteMission } from './DeleteMission'
import { ApiError } from '../lib/api'

const mockDelete = vi.fn()
vi.mock('../lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/api')>()),
  apiDelete: (...a: unknown[]) => mockDelete(...a),
}))

const onDeleted = vi.fn()
beforeEach(() => { mockDelete.mockReset(); onDeleted.mockReset() })

const open = () => userEvent.click(screen.getByRole('button', { name: /^Delete/ }))
const confirmBtn = () => screen.getAllByRole('button', { name: 'Delete' }).at(-1)!

describe('DeleteMission', () => {
  it('names the mission and sends exactly one DELETE to the encoded URL on confirm', async () => {
    mockDelete.mockResolvedValue(undefined)
    render(<DeleteMission name="a/b c" onDeleted={onDeleted} />)
    await open()
    expect(screen.getByRole('dialog', { name: 'Delete a/b c?' })).toBeInTheDocument()
    expect(screen.getByText(/cleaned up according to its cleanup policy/)).toBeInTheDocument()
    await userEvent.click(confirmBtn())
    await waitFor(() => expect(onDeleted).toHaveBeenCalledTimes(1))
    expect(mockDelete).toHaveBeenCalledTimes(1)
    expect(mockDelete.mock.calls[0][0]).toBe('/api/missions/a%2Fb%20c')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('cancel and Escape send no request and return focus to the button', async () => {
    render(<DeleteMission name="m1" onDeleted={onDeleted} />)
    const trigger = screen.getByRole('button', { name: /^Delete/ })
    await open()
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(trigger).toHaveFocus()
    await open()
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(trigger).toHaveFocus()
    expect(mockDelete).not.toHaveBeenCalled()
    expect(onDeleted).not.toHaveBeenCalled()
  })

  it('keeps the dialog open and shows the message on 409', async () => {
    mockDelete.mockRejectedValue(new ApiError(409, 'mission is still active'))
    render(<DeleteMission name="m1" onDeleted={onDeleted} />)
    await open()
    await userEvent.click(confirmBtn())
    expect(await screen.findByRole('alert')).toHaveTextContent('mission is still active')
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(onDeleted).not.toHaveBeenCalled()
  })

  it('keeps the dialog open and shows the message on a network error', async () => {
    mockDelete.mockRejectedValue(new TypeError('Failed to fetch'))
    render(<DeleteMission name="m1" onDeleted={onDeleted} />)
    await open()
    await userEvent.click(confirmBtn())
    expect(await screen.findByRole('alert')).toHaveTextContent('Failed to fetch')
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })

  it('treats 404 as already deleted', async () => {
    mockDelete.mockRejectedValue(new ApiError(404, 'not found'))
    render(<DeleteMission name="m1" onDeleted={onDeleted} />)
    await open()
    await userEvent.click(confirmBtn())
    await waitFor(() => expect(onDeleted).toHaveBeenCalledTimes(1))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('sends one request on a double click', async () => {
    mockDelete.mockImplementation(() => new Promise(r => setTimeout(r, 20)))
    render(<DeleteMission name="m1" onDeleted={onDeleted} />)
    await open()
    await userEvent.dblClick(confirmBtn())
    await waitFor(() => expect(onDeleted).toHaveBeenCalledTimes(1))
    expect(mockDelete).toHaveBeenCalledTimes(1)
  })

  it('sends one request when confirm is clicked twice in the same tick', async () => {
    mockDelete.mockResolvedValue(undefined)
    render(<DeleteMission name="m1" onDeleted={onDeleted} />)
    await open()
    const confirm = confirmBtn()
    // Two native clicks before React re-renders: the disabled state cannot stop the second one.
    confirm.click()
    confirm.click()
    await waitFor(() => expect(onDeleted).toHaveBeenCalledTimes(1))
    expect(mockDelete).toHaveBeenCalledTimes(1)
  })

  it('shows no error when the dialog opens', async () => {
    render(<DeleteMission name="m1" onDeleted={onDeleted} />)
    await open()
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('forgets the error when the dialog is cancelled', async () => {
    mockDelete.mockRejectedValue(new ApiError(409, 'mission is still active'))
    render(<DeleteMission name="m1" onDeleted={onDeleted} />)
    await open()
    await userEvent.click(confirmBtn())
    expect(await screen.findByRole('alert')).toHaveTextContent('mission is still active')
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    await open()
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('does not close while the delete is in flight, even on Escape', async () => {
    let finish: () => void = () => {}
    mockDelete.mockImplementation(() => new Promise<void>((resolve) => { finish = resolve }))
    render(<DeleteMission name="m1" onDeleted={onDeleted} />)
    await open()
    await userEvent.click(confirmBtn())
    await userEvent.keyboard('{Escape}')
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    finish()
    await waitFor(() => expect(onDeleted).toHaveBeenCalledTimes(1))
  })

  it('disables Cancel and the confirm button while the request is in flight', async () => {
    let finish: () => void = () => {}
    mockDelete.mockImplementation(() => new Promise<void>((resolve) => { finish = resolve }))
    render(<DeleteMission name="m1" onDeleted={onDeleted} />)
    await open()
    await userEvent.click(confirmBtn())
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled()
    expect(confirmBtn()).toBeDisabled()
    finish()
    await waitFor(() => expect(onDeleted).toHaveBeenCalledTimes(1))
  })

  it('clears the previous error when a retry starts', async () => {
    let finish: () => void = () => {}
    mockDelete
      .mockRejectedValueOnce(new ApiError(409, 'mission is still active'))
      .mockImplementationOnce(() => new Promise<void>((resolve) => { finish = resolve }))
    render(<DeleteMission name="m1" onDeleted={onDeleted} />)
    await open()
    await userEvent.click(confirmBtn())
    expect(await screen.findByRole('alert')).toHaveTextContent('mission is still active')
    await userEvent.click(confirmBtn())
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    finish()
    await waitFor(() => expect(onDeleted).toHaveBeenCalledTimes(1))
  })

  it('shows a generic message when the failure is not an Error', async () => {
    mockDelete.mockRejectedValue('boom')
    render(<DeleteMission name="m1" onDeleted={onDeleted} />)
    await open()
    await userEvent.click(confirmBtn())
    expect(await screen.findByRole('alert')).toHaveTextContent('Delete failed')
    expect(onDeleted).not.toHaveBeenCalled()
  })

  it('shows a generic message when the Error has no message', async () => {
    mockDelete.mockRejectedValue(new Error(''))
    render(<DeleteMission name="m1" onDeleted={onDeleted} />)
    await open()
    await userEvent.click(confirmBtn())
    expect(await screen.findByRole('alert')).toHaveTextContent('Delete failed')
  })

  it('re-enables the dialog after a failure so a retry sends a second request', async () => {
    mockDelete
      .mockRejectedValueOnce(new ApiError(409, 'mission is still active'))
      .mockResolvedValueOnce(undefined)
    render(<DeleteMission name="m1" onDeleted={onDeleted} />)
    await open()
    await userEvent.click(confirmBtn())
    await screen.findByRole('alert')
    expect(confirmBtn()).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeEnabled()
    await userEvent.click(confirmBtn())
    await waitFor(() => expect(onDeleted).toHaveBeenCalledTimes(1))
    expect(mockDelete).toHaveBeenCalledTimes(2)
  })

  it('re-enables the dialog after a success so the next open can delete again', async () => {
    mockDelete.mockResolvedValue(undefined)
    render(<DeleteMission name="m1" onDeleted={onDeleted} />)
    await open()
    await userEvent.click(confirmBtn())
    await waitFor(() => expect(onDeleted).toHaveBeenCalledTimes(1))
    await open()
    expect(confirmBtn()).toBeEnabled()
    await userEvent.click(confirmBtn())
    await waitFor(() => expect(onDeleted).toHaveBeenCalledTimes(2))
    expect(mockDelete).toHaveBeenCalledTimes(2)
  })
})
