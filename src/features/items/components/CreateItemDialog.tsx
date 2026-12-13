import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import toast from 'react-hot-toast';
import { useI18n } from '@/shared/i18n/i18n';
import { toApiError } from '@/shared/lib/http';
import { Button, Dialog, Field } from '@/shared/ui';
import { useCreateItem } from '../api/items';
import { ItemFormSchema, type ItemFormValues } from '../model/item';

const EMPTY: ItemFormValues = { name: '', code: '', quantity: '', minWeight: '', maxWeight: '' };

export function CreateItemDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  const { t } = useI18n();
  const create = useCreateItem();
  const form = useForm<ItemFormValues>({
    resolver: zodResolver(ItemFormSchema),
    mode: 'onBlur',
    defaultValues: EMPTY,
  });
  const errors = form.formState.errors;
  const msg = (key?: string) => (key ? t(key, { max: 80, min: 0 }) : undefined);

  const close = (o: boolean) => {
    if (!o) form.reset(EMPTY);
    onOpenChange(o);
  };

  const onSubmit = form.handleSubmit(
    (values) =>
      create.mutate(values, {
        onSuccess: () => {
          toast.success(t('items.created'));
          close(false);
        },
        onError: (error) => {
          const apiError = toApiError(error);
          for (const [field, message] of Object.entries(apiError.fieldErrors)) {
            form.setError(field as keyof ItemFormValues, { message });
          }
          if (!Object.keys(apiError.fieldErrors).length) toast.error(t(`errors.${apiError.code}`));
        },
      }),
    () => form.setFocus(Object.keys(form.formState.errors)[0] as keyof ItemFormValues),
  );

  return (
    <Dialog
      qa="create-item"
      open={open}
      onOpenChange={close}
      title={t('items.formTitle')}
      footer={
        <>
          <Button variant="secondary" onClick={() => close(false)}>
            {t('common.cancel')}
          </Button>
          <Button data-qa="submit" type="submit" form="create-item-form" disabled={create.isPending}>
            {t('common.save')}
          </Button>
        </>
      }
    >
      <form
        id="create-item-form"
        data-qa-form="create-item"
        noValidate
        onSubmit={onSubmit}
        className="grid gap-4 md:grid-cols-2"
      >
        <Field
          className="md:col-span-2"
          label={t('items.fieldName')}
          hint={t('items.fieldNameHint')}
          error={msg(errors.name?.message)}
          {...form.register('name')}
        />
        <Field
          label={t('items.fieldCode')}
          hint={t('items.fieldCodeHint')}
          error={msg(errors.code?.message)}
          {...form.register('code')}
        />
        <Field
          label={t('items.fieldQuantity')}
          inputMode="numeric"
          error={msg(errors.quantity?.message)}
          {...form.register('quantity')}
        />
        <Field
          label={t('items.fieldMinWeight')}
          inputMode="decimal"
          error={msg(errors.minWeight?.message)}
          {...form.register('minWeight')}
        />
        <Field
          label={t('items.fieldMaxWeight')}
          inputMode="decimal"
          error={msg(errors.maxWeight?.message)}
          {...form.register('maxWeight')}
        />
      </form>
    </Dialog>
  );
}
