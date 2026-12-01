'use client'

import { Camera, MonitorCheck } from 'lucide-react'
import { canProfessorAddProof, type ProofOfClass } from '@polycheck/shared'
import { ProofPhotoGrid } from './ProofPhotoGrid'
import { ProofUploader } from './ProofUploader'
import { PhotoReportButton } from './PhotoReportButton'

/**
 * One class's proof that it met: photos of a face-to-face class, or screenshots of an online
 * meeting. The professor can add them on the day of the class or later.
 */
export function ClassProofPanel({
  session,
  online,
  proofs,
  uploader,
  onUploaded,
  onDelete,
  isDeleting,
  hideHeading = false,
}: {
  session: { id: string; sectionId: string; date: string }
  online: boolean
  proofs: ProofOfClass[]
  /** The professor, when they may add proof here. */
  uploader?: { id: string; fullName: string }
  onUploaded: () => void | Promise<void>
  onDelete?: (proof: ProofOfClass) => void
  isDeleting?: (proof: ProofOfClass) => boolean
  /** For a window that already carries the title. */
  hideHeading?: boolean
}) {
  const title = online ? 'Proof of meeting' : 'Class photos'
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {hideHeading ? null : (
          <>
            {online ? (
              <MonitorCheck aria-hidden="true" className="h-5 w-5 text-maroon dark:text-golden" />
            ) : (
              <Camera aria-hidden="true" className="h-5 w-5 text-maroon dark:text-golden" />
            )}
            <h2 className="text-base font-bold dark:text-white">{title}</h2>
            <span className="text-xs text-zinc-500 dark:text-zinc-400">({proofs.length})</span>
          </>
        )}
        {proofs.length > 0 ? (
          <div className="ml-auto">
            <PhotoReportButton scope={{ sessionId: session.id }} label={session.date} />
          </div>
        ) : null}
      </div>
      <p className="text-sm text-zinc-600 dark:text-zinc-400">
        {online
          ? 'Add screenshots of the meeting, such as the participant list. Your class QAC can add them during class too.'
          : 'Photos of the class meeting, from you or your class QAC.'}
      </p>
      {proofs.length === 0 ? (
        <p className="border border-dashed border-zinc-300 px-4 py-5 text-center text-sm text-zinc-500 dark:border-zinc-700 dark:text-zinc-400">
          {online ? 'No proof of this meeting yet.' : 'No photos of this class yet.'}
        </p>
      ) : (
        <ProofPhotoGrid proofs={proofs} onDelete={onDelete} isDeleting={isDeleting} />
      )}
      {uploader && canProfessorAddProof(session) ? (
        <ProofUploader
          sectionId={session.sectionId}
          sessionId={session.id}
          alreadyUploaded={0}
          unlimited
          screenshots={online}
          uploader={uploader}
          onUploaded={onUploaded}
        />
      ) : null}
    </div>
  )
}
