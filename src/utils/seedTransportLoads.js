import 'dotenv/config'
import mongoose from 'mongoose'
import { Category } from '../models/Category.js'

// Create missing groups only. Preserve admin edits and unpublished groups.
const groups = [
  { name: 'Construction Machine', loadSource: 'machines', description: 'Machines for rent or sale' },
  { name: 'Construction Material', loadSource: 'materials', description: 'Published construction materials' },
  { name: 'Other Items', loadSource: 'custom', description: 'Select an item or enter its name',
    loadItems: ['Generator', 'Container', 'Site Cabin', 'Industrial Equipment'] },
]

try {
  await mongoose.connect(process.env.MONGODB_URI, {autoIndex:false, autoCreate:false})
  await mongoose.connection.transaction(async session => {
    for (const group of groups) {
      const item = new Category({...group, categoryType:'transport_load'})
      await item.validate()
      const existing = await Category.exists({categoryType:'transport_load',slug:item.slug}).session(session)
      if (!existing) await item.save({session})
    }
  })
  console.log('Transport load categories ready')
} finally {
  await mongoose.disconnect()
}
