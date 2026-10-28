import { FormColorPicker } from '@repo/ui/form/form-color-picker';
import { FormInput } from '@repo/ui/form/form-input';
import { FormTextarea } from '@repo/ui/form/form-textarea';
import type { Control } from 'react-hook-form';
import type { RegionFormData } from './-region-form';

export function RegionFormFields({ control }: { control: Control<RegionFormData> }) {
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormInput control={control} name="name" label="Name" />
        <FormInput control={control} name="slug" label="Slug" description="Leave blank to derive it from the name." />
      </div>
      <FormTextarea control={control} name="description" label="Description" />
      <div className="grid gap-4 sm:grid-cols-2">
        <FormColorPicker control={control} name="color" label="Color" />
        <FormInput
          control={control}
          name="priority"
          label="Priority"
          description="Lowest priority wins when boundaries overlap (default 100)."
        />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormInput control={control} name="centroidLat" label="Centroid latitude" />
        <FormInput control={control} name="centroidLng" label="Centroid longitude" />
      </div>
      <FormTextarea
        control={control}
        name="boundaryJson"
        label="Boundary (GeoJSON MultiPolygon)"
        description='Paste a GeoJSON MultiPolygon, e.g. {"type":"MultiPolygon","coordinates":[...]}.'
        rows={10}
      />
    </>
  );
}
