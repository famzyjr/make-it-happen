ALTER TABLE public.tasks
    ADD CONSTRAINT tasks_user_id_id_key UNIQUE (user_id, id);

ALTER TABLE public.schedules
    ADD COLUMN task_id TEXT;

ALTER TABLE public.schedules
    ADD CONSTRAINT schedules_user_task_fkey
    FOREIGN KEY (user_id, task_id)
    REFERENCES public.tasks (user_id, id)
    DEFERRABLE INITIALLY DEFERRED;

CREATE INDEX idx_schedules_user_task_id
    ON public.schedules (user_id, task_id)
    WHERE task_id IS NOT NULL;
