const ISO_DATE_LENGTH = 10

export const exportRenderRecoveryBackup = async (): Promise<
  { readonly omittedCount: number } | undefined
> => {
  const [{ exportBackupV2 }, { downloadAsJson }] = await Promise.all([
    import('./optionsBackupV2Export'),
    import('@/features/options/lib/import-export'),
  ])
  const { envelope, omissions } = await exportBackupV2()
  const date = new Date().toISOString().slice(0, ISO_DATE_LENGTH)

  await downloadAsJson(envelope, `tabbin-backup-${date}.json`)
  return omissions.length > 0 ? { omittedCount: omissions.length } : undefined
}
