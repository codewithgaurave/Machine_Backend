import mongoose from 'mongoose'

const categorySchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    slug: { type: String, required: true, lowercase: true, trim: true },
    loadSource: { type: String, enum: ['machines', 'materials', 'custom'], default: 'custom' },
    loadImages: [{ _id: false, name: {type:String,trim:true}, image: String }],
    loadItems: [{ type: String, trim: true, maxlength: 120 }],
    capacity: { type: String, trim: true, maxlength: 60, default: '' },
    description: { type: String, default: '', trim: true },
    image: { type: String, default: '' },
    icon: { type: String, default: 'Truck' },
    subcategories: { type: Number, default: 1 },
    machinesCount: { type: Number, default: 0 },
    requestedByOwner: { type: String, select: false },
    submittedByOwner: { type: Boolean, default: false },
    gradesSeeded: { type: Boolean, default: false },
    gradesSeededVersion: { type: Number, default: 0 },
    categoryType: {
      type: String,
      default: 'rent',
      enum: ['rent', 'sell', 'transport', 'transport_load', 'material'],
    },
    status: {
      type: String,
      default: 'Active',
      enum: ['Active', 'Inactive'],
    },
  },
  { timestamps: true }
)

categorySchema.index({ categoryType: 1, name: 1 }, {
  unique: true, collation: { locale: 'en', strength: 2 },
})
categorySchema.index({ categoryType: 1, slug: 1 }, { unique: true })

// Pre-validate hook: generate slug if not provided
categorySchema.pre('validate', function (next) {
  if (this.name && !this.slug) {
    this.slug = this.name
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\p{M}]+/gu, '-')
      .replace(/(^-|-$)+/g, '')
  }
  next()
})

export const Category = mongoose.model('Category', categorySchema)

export async function ensureCategoryIndexes() {
  // Install both replacements before retiring the old global constraints.
  await Category.createIndexes()
  for (const index of await Category.collection.indexes()) {
    if (index.unique && Object.keys(index.key).length === 1 &&
        (index.key.name === 1 || index.key.slug === 1)) {
      await Category.collection.dropIndex(index.name)
    }
  }
}
