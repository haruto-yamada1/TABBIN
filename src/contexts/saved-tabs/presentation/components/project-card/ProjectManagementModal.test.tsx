// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
// eslint-disable-next-line eslint/no-unused-vars
import { dirname, resolve } from 'node:path'
// eslint-disable-next-line eslint/no-unused-vars
import { fileURLToPath } from 'node:url'

import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { assert, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { SavedTabsResponsiveLayoutProvider } from '@/contexts/saved-tabs/presentation/components/SavedTabsResponsiveLayoutContext'
import type { SavedTabsCustomProjectDto as CustomProject } from '@/contexts/saved-tabs/presentation/types/SavedTabsCompatibilityViewModel'
import { pressImeConfirmEnter } from '@/test/imeEvents'

const projectManagementModalI18nState = vi.hoisted(() => ({
  language: 'ja' as 'en' | 'ja',
}))

vi.mock('@/components/ui/tooltip', () => ({
  Tooltip: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  TooltipTrigger: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
  TooltipContent: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
}))

vi.mock('@/components/ui/dialog', () => ({
  Dialog: ({
    open,
    onOpenChange,
    children,
  }: {
    open: boolean
    onOpenChange?: (open: boolean) => void
    children: React.ReactNode
  }) => (
    <div data-testid='dialog-root'>
      <button onClick={() => onOpenChange?.(false)} type='button'>
        dialog-close
      </button>
      {open ? children : null}
    </div>
  ),
  DialogContent: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  DialogHeader: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  DialogTitle: ({ children }: { children: React.ReactNode }) => (
    <h2>{children}</h2>
  ),
}))

vi.mock('@/features/i18n/context/I18nProvider', async () => {
  const { getMessages } = await vi.importActual<
    // eslint-disable-next-line typescript/consistent-type-imports
    typeof import('@/features/i18n/messages')
  >('@/features/i18n/messages')

  return {
    useI18n: () => ({
      language: projectManagementModalI18nState.language,
      t: (key: string, fallback?: string, values?: Record<string, string>) => {
        const messages = getMessages(projectManagementModalI18nState.language)
        const template =
          messages[key as keyof typeof messages] ?? fallback ?? key
        return template.replaceAll(
          /\{\{(\w+)\}\}/g,
          (_, token) => values?.[token] ?? '',
        )
      },
    }),
  }
})

import { ProjectManagementModal } from './ProjectManagementModal'

const project: CustomProject = {
  id: 'project-1',
  name: 'Project Alpha',
  projectKeywords: {
    titleKeywords: ['urgent'],
    urlKeywords: ['docs'],
    domainKeywords: ['example.com'],
  },
  categories: [],
  createdAt: 1,
  updatedAt: 1,
}

const uncategorizedProject: CustomProject = {
  id: 'custom-uncategorized',
  name: '未分類',
  projectKeywords: {
    titleKeywords: [],
    urlKeywords: [],
    domainKeywords: [],
  },
  categories: [],
  createdAt: 1,
  updatedAt: 1,
}

describe('ProjectManagementModal', () => {
  const requestAnimationFrameCallbacks: FrameRequestCallback[] = []

  const flushAnimationFrames = () => {
    const callbacks = requestAnimationFrameCallbacks.splice(0)
    callbacks.forEach((callback) => {
      callback(0)
    })
  }

  beforeEach(() => {
    vi.clearAllMocks()
    projectManagementModalI18nState.language = 'ja'
    requestAnimationFrameCallbacks.length = 0
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.spyOn(HTMLInputElement.prototype, 'focus').mockImplementation(() => {})
    vi.spyOn(HTMLInputElement.prototype, 'select').mockImplementation(() => {})
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      requestAnimationFrameCallbacks.push(callback)
      return 1
    })
    Object.defineProperty(document, 'readyState', {
      configurable: true,
      get: () => 'complete',
    })
  })

  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('shared ui button を使い、生の button 要素を残さない', () => {
    const source = readFileSync(
      resolve(import.meta.dirname, './ProjectManagementModal.tsx'),
      'utf8',
    )

    expect(source).not.toContain('<button')
  })

  it('閉じているときは何も描画しない', () => {
    const { container } = render(
      <ProjectManagementModal
        isOpen={false}
        onClose={vi.fn()}
        project={project}
      />,
    )

    expect(container.textContent).toBe('')
  })

  it('未分類プロジェクトでは名前変更と削除操作を表示しない', () => {
    render(
      <ProjectManagementModal
        isOpen
        onClose={vi.fn()}
        project={uncategorizedProject}
      />,
    )

    expect(screen.queryByRole('button', { name: '名前を変更' })).toBeNull()
    expect(
      screen.queryByRole('button', { name: 'プロジェクトを削除' }),
    ).toBeNull()
    expect(
      screen.getByRole('button', { name: '未分類' }).getAttribute('disabled'),
    ).not.toBeNull()
  })

  it('リネーム入力のバリデーションと blur 保存を処理する', async () => {
    const user = userEvent.setup()
    const onRenameProject = vi.fn().mockResolvedValue(undefined)

    render(
      <ProjectManagementModal
        isOpen
        onClose={vi.fn()}
        project={project}
        onRenameProject={onRenameProject}
      />,
    )

    await user.click(screen.getByRole('button', { name: '名前を変更' }))
    flushAnimationFrames()

    const initialFocusCalls = vi.mocked(HTMLInputElement.prototype.focus).mock
      .calls.length
    expect(initialFocusCalls).toBeGreaterThan(0)

    expect(HTMLInputElement.prototype.select).toHaveBeenCalledTimes(1)

    const input = screen.getByPlaceholderText('例: ウェブサイトリニューアル')
    // Radix Dialog focus trap prevents userEvent from focusing inputs
    // eslint-disable-next-line testing-library/prefer-user-event
    fireEvent.change(input, { target: { value: '   ' } })
    expect(screen.getByText('プロジェクト名を入力してください')).toBeTruthy()

    fireEvent.blur(input)

    expect(vi.mocked(HTMLInputElement.prototype.focus).mock.calls.length).toBe(
      initialFocusCalls + 1,
    )

    // Radix Dialog focus trap prevents userEvent from focusing inputs
    // eslint-disable-next-line testing-library/prefer-user-event
    fireEvent.change(input, { target: { value: 'Project Beta' } })
    fireEvent.blur(input)

    await waitFor(() => {
      expect(onRenameProject).toHaveBeenCalledWith('project-1', 'Project Beta')
    })
    expect(
      screen.getByRole('heading', { name: '「Project Beta」の設定' }),
    ).toBeTruthy()
    expect(screen.getByRole('button', { name: '名前を変更' })).toBeTruthy()
  })

  it('Escape でリネームをキャンセルし、未設定ハンドラではエラーを握る', async () => {
    const user = userEvent.setup()
    render(
      <ProjectManagementModal isOpen onClose={vi.fn()} project={project} />,
    )

    await user.click(screen.getByRole('button', { name: 'Project Alpha' }))
    const input = screen.getByPlaceholderText('例: ウェブサイトリニューアル')
    // Radix Dialog focus trap prevents userEvent from focusing inputs
    // eslint-disable-next-line testing-library/prefer-user-event
    fireEvent.keyDown(input, { key: 'Escape' })
    expect(screen.getByRole('button', { name: 'Project Alpha' })).toBeTruthy()

    await user.click(screen.getByRole('button', { name: 'Project Alpha' }))
    const emptyInput = screen.getByPlaceholderText(
      '例: ウェブサイトリニューアル',
    )
    // Radix Dialog focus trap prevents userEvent from focusing inputs
    // eslint-disable-next-line testing-library/prefer-user-event
    fireEvent.change(emptyInput, { target: { value: 'Project Alpha' } })
    fireEvent.blur(emptyInput)
    expect(screen.getByRole('button', { name: 'Project Alpha' })).toBeTruthy()

    await user.click(screen.getByRole('button', { name: '名前を変更' }))
    const secondInput = screen.getByPlaceholderText(
      '例: ウェブサイトリニューアル',
    )
    // Radix Dialog focus trap prevents userEvent from focusing inputs
    // eslint-disable-next-line testing-library/prefer-user-event
    fireEvent.change(secondInput, { target: { value: 'Project Gamma' } })
    // Radix Dialog focus trap prevents userEvent from focusing inputs
    // eslint-disable-next-line testing-library/prefer-user-event
    fireEvent.keyDown(secondInput, { key: 'Enter' })

    await waitFor(() => {
      expect(console.error).toHaveBeenCalledWith(
        'プロジェクト名の更新に失敗:',
        expect.any(Error),
      )
    })
  })

  it('削除確認のキャンセルと削除成功を処理する', async () => {
    const user = userEvent.setup()
    const onDeleteProject = vi.fn().mockResolvedValue(undefined)
    const onClose = vi.fn()

    render(
      <ProjectManagementModal
        isOpen
        onClose={onClose}
        project={project}
        onDeleteProject={onDeleteProject}
      />,
    )

    await user.click(screen.getByRole('button', { name: 'プロジェクトを削除' }))
    expect(
      screen.getByText(
        /このプロジェクトに含まれるすべてのタブとの紐付けも解除されます/,
      ),
    ).toBeTruthy()

    await user.click(screen.getByRole('button', { name: 'キャンセル' }))
    expect(screen.queryByText('削除')).toBeNull()

    await user.click(screen.getByRole('button', { name: 'プロジェクトを削除' }))
    await user.click(screen.getByRole('button', { name: '削除' }))

    await waitFor(() => {
      expect(onDeleteProject).toHaveBeenCalledWith('project-1')
    })
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('onOpenChange は loading 中や document loading 中は閉じない', async () => {
    const user = userEvent.setup()
    let resolveRename: (() => void) | undefined
    const onClose = vi.fn()
    const onRenameProject = vi.fn(
      async () =>
        new Promise<void>((resolve) => {
          resolveRename = resolve
        }),
    )

    render(
      <ProjectManagementModal
        isOpen
        onClose={onClose}
        project={project}
        onRenameProject={onRenameProject}
      />,
    )

    await user.click(screen.getByRole('button', { name: '名前を変更' }))
    const input = screen.getByPlaceholderText('例: ウェブサイトリニューアル')
    // Radix Dialog focus trap prevents userEvent from focusing inputs
    // eslint-disable-next-line testing-library/prefer-user-event
    fireEvent.change(input, { target: { value: 'Project Delta' } })
    // Radix Dialog focus trap prevents userEvent from focusing inputs
    // eslint-disable-next-line testing-library/prefer-user-event
    fireEvent.keyDown(input, { key: 'Enter' })
    await user.click(screen.getByRole('button', { name: 'dialog-close' }))
    expect(onClose).not.toHaveBeenCalled()

    resolveRename?.()
    await waitFor(() => {
      expect(onRenameProject).toHaveBeenCalledWith('project-1', 'Project Delta')
    })

    Object.defineProperty(document, 'readyState', {
      configurable: true,
      get: () => 'loading',
    })
    await user.click(screen.getByRole('button', { name: 'dialog-close' }))
    expect(onClose).not.toHaveBeenCalled()

    Object.defineProperty(document, 'readyState', {
      configurable: true,
      get: () => 'complete',
    })
    await user.click(screen.getByRole('button', { name: 'dialog-close' }))
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('プロジェクトキーワードを blur で保存する', async () => {
    const user = userEvent.setup()
    const onUpdateProjectKeywords = vi.fn().mockResolvedValue(undefined)

    render(
      <ProjectManagementModal
        isOpen
        onClose={vi.fn()}
        project={project}
        onUpdateProjectKeywords={onUpdateProjectKeywords}
      />,
    )

    const titleInput = screen.getByLabelText('タイトルキーワード')
    const urlInput = screen.getByLabelText('URLキーワード')
    const domainInput = screen.getByLabelText('ドメインキーワード')

    // Radix Dialog focus trap prevents userEvent from focusing inputs
    // eslint-disable-next-line testing-library/prefer-user-event
    fireEvent.change(titleInput, { target: { value: 'release' } })
    // Radix Dialog focus trap prevents userEvent from focusing inputs
    // eslint-disable-next-line testing-library/prefer-user-event
    fireEvent.keyDown(titleInput, { key: 'Enter' })
    // Radix Dialog focus trap prevents userEvent from focusing inputs
    // eslint-disable-next-line testing-library/prefer-user-event
    fireEvent.change(urlInput, { target: { value: 'spec' } })
    fireEvent.blur(urlInput)
    // Radix Dialog focus trap prevents userEvent from focusing inputs
    // eslint-disable-next-line testing-library/prefer-user-event
    fireEvent.change(domainInput, { target: { value: 'github.com' } })
    // Radix Dialog focus trap prevents userEvent from focusing inputs
    // eslint-disable-next-line testing-library/prefer-user-event
    fireEvent.keyDown(domainInput, { key: 'Enter' })

    const deleteButtons = screen.getAllByRole('button', {
      name: /^キーワード .* を削除$/u,
    })
    const firstDeleteButton = deleteButtons[0]
    assert.isDefined(firstDeleteButton)
    await user.click(firstDeleteButton)

    fireEvent.blur(domainInput)

    await waitFor(() => {
      expect(onUpdateProjectKeywords).toHaveBeenCalledWith('project-1', {
        titleKeywords: ['release'],
        urlKeywords: ['docs', 'spec'],
        domainKeywords: ['example.com', 'github.com'],
      })
    })
  })

  it('各 keyword input の Enter/blur と URL/domain 削除を処理する', async () => {
    const user = userEvent.setup()
    const onUpdateProjectKeywords = vi.fn().mockResolvedValue(undefined)
    render(
      <ProjectManagementModal
        isOpen
        onClose={vi.fn()}
        project={project}
        onUpdateProjectKeywords={onUpdateProjectKeywords}
      />,
    )
    const titleInput = screen.getByLabelText('タイトルキーワード')
    const urlInput = screen.getByLabelText('URLキーワード')
    const domainInput = screen.getByLabelText('ドメインキーワード')

    // Radix Dialog focus trap prevents userEvent from focusing inputs
    // eslint-disable-next-line testing-library/prefer-user-event
    fireEvent.change(titleInput, { target: { value: 'release' } })
    fireEvent.blur(titleInput)
    // Radix Dialog focus trap prevents userEvent from focusing inputs
    // eslint-disable-next-line testing-library/prefer-user-event
    fireEvent.change(urlInput, { target: { value: 'spec' } })
    // Radix Dialog focus trap prevents userEvent from focusing inputs
    // eslint-disable-next-line testing-library/prefer-user-event
    fireEvent.keyDown(urlInput, { key: 'Enter' })
    // Radix Dialog focus trap prevents userEvent from focusing inputs
    // eslint-disable-next-line testing-library/prefer-user-event
    fireEvent.change(domainInput, { target: { value: 'github.com' } })
    fireEvent.blur(domainInput)

    const urlDeleteButton = within(
      screen.getByTestId('keyword-badge-docs'),
    ).getByRole('button')
    await user.click(urlDeleteButton)
    const domainDeleteButton = within(
      screen.getByTestId('keyword-badge-example.com'),
    ).getByRole('button')
    await user.click(domainDeleteButton)

    await waitFor(() => {
      expect(onUpdateProjectKeywords).toHaveBeenCalledWith(
        'project-1',
        expect.objectContaining({ urlKeywords: ['spec'] }),
      )
      expect(onUpdateProjectKeywords).toHaveBeenCalledWith(
        'project-1',
        expect.objectContaining({ domainKeywords: ['github.com'] }),
      )
    })
  })

  it('未分類プロジェクト名の click は rename を開始しない', async () => {
    const user = userEvent.setup()
    render(
      <ProjectManagementModal
        isOpen
        onClose={vi.fn()}
        project={uncategorizedProject}
      />,
    )

    await user.click(screen.getByText('未分類'))

    expect(screen.queryByRole('textbox', { name: 'プロジェクト名' })).toBeNull()
  })

  it('削除ハンドラ未設定でも例外で落とさない', async () => {
    const user = userEvent.setup()
    render(
      <ProjectManagementModal isOpen onClose={vi.fn()} project={project} />,
    )

    await user.click(screen.getByRole('button', { name: 'プロジェクトを削除' }))
    await user.click(screen.getByRole('button', { name: '削除' }))

    await waitFor(() => {
      expect(console.error).toHaveBeenCalledWith(
        'プロジェクトの削除に失敗しました:',
        expect.any(Error),
      )
    })
  })

  it.each([
    ['タイトルキーワード', 'titleKeywords'],
    ['URLキーワード', 'urlKeywords'],
    ['ドメインキーワード', 'domainKeywords'],
  ])(
    '%s は変換を確定する Enter では追加せず、確定後の Enter で追加する',
    async (label, field) => {
      const onUpdateProjectKeywords = vi.fn().mockResolvedValue(undefined)
      render(
        <ProjectManagementModal
          isOpen
          onClose={vi.fn()}
          project={project}
          onUpdateProjectKeywords={onUpdateProjectKeywords}
        />,
      )
      const input = screen.getByLabelText(label)
      // Radix Dialog focus trap prevents userEvent from focusing inputs
      // eslint-disable-next-line testing-library/prefer-user-event
      fireEvent.change(input, { target: { value: '仕事' } })

      pressImeConfirmEnter(input)
      expect(input).toHaveValue('仕事')
      expect(onUpdateProjectKeywords).not.toHaveBeenCalled()

      // Radix Dialog focus trap prevents userEvent from focusing inputs
      // eslint-disable-next-line testing-library/prefer-user-event
      fireEvent.keyDown(input, { key: 'Enter' })
      await waitFor(() => {
        expect(onUpdateProjectKeywords).toHaveBeenCalledWith(
          'project-1',
          expect.objectContaining({
            [field]: expect.arrayContaining(['仕事']),
          }),
        )
      })
    },
  )

  it('変換を確定する Enter ではプロジェクト名を変えず、確定後の Enter で変更する', async () => {
    const user = userEvent.setup()
    const onRenameProject = vi.fn().mockResolvedValue(undefined)
    render(
      <ProjectManagementModal
        isOpen
        onClose={vi.fn()}
        project={project}
        onRenameProject={onRenameProject}
      />,
    )
    await user.click(screen.getByRole('button', { name: '名前を変更' }))
    const input = screen.getByPlaceholderText('例: ウェブサイトリニューアル')
    // Radix Dialog focus trap prevents userEvent from focusing inputs
    // eslint-disable-next-line testing-library/prefer-user-event
    fireEvent.change(input, { target: { value: '仕事' } })

    pressImeConfirmEnter(input)
    expect(onRenameProject).not.toHaveBeenCalled()

    // Radix Dialog focus trap prevents userEvent from focusing inputs
    // eslint-disable-next-line testing-library/prefer-user-event
    fireEvent.keyDown(input, { key: 'Enter' })
    await waitFor(() => {
      expect(onRenameProject).toHaveBeenCalledWith('project-1', '仕事')
    })
  })

  it('処理中は onBlur と削除ボタンを再実行しない', async () => {
    const user = userEvent.setup()
    let resolveRename: (() => void) | undefined
    let resolveDelete: (() => void) | undefined
    const onRenameProject = vi.fn(
      async () =>
        new Promise<void>((resolve) => {
          resolveRename = resolve
        }),
    )
    const onDeleteProject = vi.fn(
      async () =>
        new Promise<void>((resolve) => {
          resolveDelete = resolve
        }),
    )

    const { rerender } = render(
      <ProjectManagementModal
        isOpen
        onClose={vi.fn()}
        project={project}
        onRenameProject={onRenameProject}
      />,
    )

    await user.click(screen.getByRole('button', { name: '名前を変更' }))
    const renameInput = screen.getByPlaceholderText(
      '例: ウェブサイトリニューアル',
    )
    // Radix Dialog focus trap prevents userEvent from focusing inputs
    // eslint-disable-next-line testing-library/prefer-user-event
    fireEvent.change(renameInput, { target: { value: 'Project Busy' } })
    // Radix Dialog focus trap prevents userEvent from focusing inputs
    // eslint-disable-next-line testing-library/prefer-user-event
    fireEvent.keyDown(renameInput, { key: 'Enter' })
    fireEvent.blur(renameInput)

    expect(onRenameProject).toHaveBeenCalledTimes(1)

    resolveRename?.()
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Project Busy' })).toBeTruthy()
    })

    rerender(
      <ProjectManagementModal
        isOpen
        onClose={vi.fn()}
        project={project}
        onDeleteProject={onDeleteProject}
      />,
    )

    await user.click(screen.getByRole('button', { name: 'プロジェクトを削除' }))
    await user.click(screen.getByRole('button', { name: '削除' }))
    await user.click(screen.getByRole('button', { name: '削除' }))

    expect(onDeleteProject).toHaveBeenCalledTimes(1)

    resolveDelete?.()
  })

  it('compact layout でも操作ボタンの読み上げ名と削除確定ボタンの文字を保つ', async () => {
    const user = userEvent.setup()

    render(
      <SavedTabsResponsiveLayoutProvider isCompactLayout>
        <ProjectManagementModal
          isOpen
          onClose={vi.fn()}
          project={project}
          onDeleteProject={vi.fn()}
        />
      </SavedTabsResponsiveLayoutProvider>,
    )

    expect(screen.getByRole('button', { name: '名前を変更' })).toHaveAttribute(
      'aria-label',
      '名前を変更',
    )
    await user.click(screen.getByRole('button', { name: 'プロジェクトを削除' }))
    const confirmDeleteButton = screen.getByRole('button', { name: '削除' })
    expect(within(confirmDeleteButton).getByText('削除')).not.toHaveClass(
      'hidden',
    )
  })
})
