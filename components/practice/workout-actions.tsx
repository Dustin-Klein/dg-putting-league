import { Button } from '@/components/ui/button';
import {
  Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger,
} from '@/components/ui/dialog';
import type { PracticeSet } from '@/lib/types/practice';

export function WorkoutSets({ sets }: { sets: PracticeSet[] }) {
  return (
    <ol aria-label="Recorded sets" className="max-h-[40dvh] divide-y overflow-auto text-sm tabular-nums">
      {sets.map((set, index) => (
        <li key={index} className="flex justify-between py-2">
          <span>Set {index + 1} · {set.distanceFt} ft</span>
          <strong>{set.makes}/{set.attempts} made</strong>
        </li>
      ))}
    </ol>
  );
}

export function WorkoutActions({ sets, canFinish, confirm }: {
  sets: PracticeSet[];
  canFinish: boolean;
  confirm: (action: 'discard' | 'finish') => void;
}) {
  return (
    <div className="flex justify-between gap-3">
      <Dialog>
        <DialogTrigger asChild><Button variant="ghost">Discard</Button></DialogTrigger>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Discard workout?</DialogTitle>
            <DialogDescription>This permanently removes your unfinished workout and all its sets.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose asChild><Button variant="outline">Cancel</Button></DialogClose>
            <DialogClose asChild>
              <Button variant="destructive" onClick={() => confirm('discard')}>Discard workout</Button>
            </DialogClose>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {canFinish && (
        <Dialog>
          <DialogTrigger asChild><Button variant="outline">Finish</Button></DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Review workout</DialogTitle>
              <DialogDescription>Check your sets. You can’t edit them after finishing.</DialogDescription>
            </DialogHeader>
            <WorkoutSets sets={sets} />
            <DialogFooter>
              <DialogClose asChild><Button variant="outline">Cancel</Button></DialogClose>
              <DialogClose asChild>
                <Button onClick={() => confirm('finish')}>Finish workout</Button>
              </DialogClose>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
