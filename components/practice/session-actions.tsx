import { Button } from '@/components/ui/button';
import {
  Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger,
} from '@/components/ui/dialog';
import { TapGuard } from './tap-guard';

export function SessionActions({ canFinish, complete, confirm }: {
  canFinish: boolean;
  complete: boolean;
  confirm: (action: 'discard' | 'finish') => void;
}) {
  return (
    <div className="flex justify-between gap-3">
      <Dialog>
        <DialogTrigger asChild><Button variant="ghost">Discard</Button></DialogTrigger>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Discard session?</DialogTitle>
            <DialogDescription>This permanently removes your unfinished session and all its sets.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose asChild><Button variant="outline">Cancel</Button></DialogClose>
            <DialogClose asChild>
              <Button variant="destructive" onClick={() => confirm('discard')}>Discard session</Button>
            </DialogClose>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {canFinish && (
        <TapGuard>
          <Button variant={complete ? 'default' : 'outline'} onClick={() => confirm('finish')}>Finish session</Button>
        </TapGuard>
      )}
    </div>
  );
}
