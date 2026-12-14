<script setup lang="ts">
/** Name, category, price, description and "on sale": shared by New product and Edit. */
export interface ProductFields {
  name: string;
  categoryId: string;
  basePrice: number | null;
  description: string;
  isActive: boolean;
}
const model = defineModel<ProductFields>({ required: true });
const { options, load } = useAdminCategories();
onMounted(load);
</script>

<template>
  <div class="grid gap-4 sm:grid-cols-2">
    <UFormField label="Name" name="name" required class="sm:col-span-2">
      <UInput
        v-model="model.name"
        size="lg"
        class="w-full"
        maxlength="100"
        placeholder="e.g. Linen Shirt"
      />
    </UFormField>
    <UFormField label="Category" name="categoryId" required>
      <USelect
        v-model="model.categoryId"
        :items="options"
        size="lg"
        class="w-full"
        placeholder="Choose a category"
      />
    </UFormField>
    <UFormField
      label="Price"
      name="basePrice"
      required
      description="Sizes can have their own price later."
    >
      <NumberField money v-model="model.basePrice" :min="0" size="lg" class="w-full" />
    </UFormField>
    <UFormField
      label="Description"
      name="description"
      class="sm:col-span-2"
      description="Fabric, fit, care. Shown on the product page."
    >
      <UTextarea v-model="model.description" :rows="4" class="w-full" maxlength="5000" />
    </UFormField>
    <UCheckbox
      v-model="model.isActive"
      label="On sale in the store"
      description="Turn off to hide it from shoppers and the counter."
      class="sm:col-span-2"
    />
  </div>
</template>
