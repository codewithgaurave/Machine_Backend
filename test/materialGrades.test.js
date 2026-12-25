import test from 'node:test'
import assert from 'node:assert/strict'
import { Category } from '../src/models/Category.js'
import { MaterialBrand } from '../src/models/MaterialBrand.js'
import {
  getMaterialCatalog,
  requestBrand,
  checkBrand,
  adminCreateMaterialOption,
  adminUpdateMaterialOption,
  adminToggleMaterialOptionStatus,
  adminDeleteMaterialOption,
} from '../src/controllers/materialController.js'

const ownerA = '9811111111'
const ownerB = '9822222222'
const catId = 'c'.repeat(24)
const optId = 'd'.repeat(24)

function makeRes() {
  return {
    code: 200,
    data: null,
    status(c) {
      this.code = c
      return this
    },
    json(payload) {
      this.data = payload
      return this
    },
  }
}

test('admin-managed seeded grades + Other pending flow works end to end', async (t) => {
  const category = {
    _id: catId,
    name: 'Cement',
    categoryType: 'material',
    status: 'Active',
    gradesSeeded: true,
    image: '',
  }

  // Start with only Admin-managed grade "OPC 43 Grade"
  const store = [
    {
      _id: 'e'.repeat(24),
      name: 'OPC 43 Grade',
      categoryId: catId,
      category: 'Cement',
      field: 'grade',
      key: `${catId}:grade:opc 43 grade`,
      requestedBy: 'admin',
      status: 'Approved',
    },
  ]

  const makeChain = (rows) => ({
    sort() { return this },
    select() { return this },
    lean: async () => rows,
  })

  t.mock.method(Category, 'findOne', () => makeChain(category))
  t.mock.method(Category, 'find', () => makeChain([category]))

  t.mock.method(MaterialBrand, 'find', (filter) => {
    let matches = store.filter((doc) => {
      if (filter.status) return doc.status === filter.status
      if (filter.$and) {
        const orStatuses = filter.$and[0].$or
        const statusOk = orStatuses.some((cond) => {
          if (cond.status && cond.requestedBy) {
            return doc.status === cond.status && doc.requestedBy === cond.requestedBy
          }
          if (cond.status) return doc.status === cond.status
          return false
        })
        return statusOk
      }
      return true
    })
    return makeChain(matches)
  })

  t.mock.method(MaterialBrand, 'exists', async (q) => {
    return store.some((d) => {
      if (q._id?.$ne && String(d._id) === String(q._id.$ne)) return false
      return d.key === q.key
    })
  })

  t.mock.method(MaterialBrand, 'create', async (fields) => {
    const created = { ...fields, _id: optId, status: fields.status || 'Pending' }
    store.push(created)
    return created
  })

  t.mock.method(MaterialBrand, 'findById', async (id) => {
    const found = store.find((d) => String(d._id) === String(id))
    if (!found) return null
    return Object.assign(found, {
      async save() { return this },
    })
  })

  t.mock.method(MaterialBrand, 'findByIdAndUpdate', async (id, update) => {
    const found = store.find((d) => String(d._id) === String(id))
    if (!found) return null
    Object.assign(found, update)
    return found
  })

  t.mock.method(MaterialBrand, 'findByIdAndDelete', async (id) => {
    const idx = store.findIndex((d) => String(d._id) === String(id))
    if (idx === -1) return null
    return store.splice(idx, 1)[0]
  })

  // 1. Owner A selects "Other" grade "White Pozzolana"
  const reqRes = makeRes()
  await requestBrand({ mobile: ownerA, user: { role: 'Owner' }, body: { field: 'grade', category: 'Cement', name: 'White Pozzolana' } }, reqRes)
  assert.equal(reqRes.code, 201)

  // 2. Submitting owner (Owner A) CAN list material with this custom grade immediately
  let allowedOwnerA = false
  await checkBrand(
    { mobile: ownerA, user: { role: 'Owner' }, body: { materialCategory: 'Cement', grade: 'White Pozzolana' } },
    makeRes(),
    () => { allowedOwnerA = true }
  )
  assert.equal(allowedOwnerA, true)

  // 3. Another owner (Owner B) CANNOT use unapproved grade
  const blockedRes = makeRes()
  await checkBrand(
    { mobile: ownerB, user: { role: 'Owner' }, body: { materialCategory: 'Cement', grade: 'White Pozzolana' } },
    blockedRes,
    assert.fail
  )
  assert.equal(blockedRes.code, 400)

  // 4. Dropdown catalog does NOT expose pending grade when Owner comes back
  const catRes1 = makeRes()
  await getMaterialCatalog({}, catRes1)
  assert.deepEqual(catRes1.data.data.specs.Cement.grades, ['OPC 43 Grade'])

  // 5. Admin approves the pending grade -> now it appears in catalog dropdown
  const approveRes = makeRes()
  await adminToggleMaterialOptionStatus({ params: { id: optId }, body: { status: 'Approved' }, user: { id: 'admin1' } }, approveRes)
  assert.equal(approveRes.code, 200)

  const catRes2 = makeRes()
  await getMaterialCatalog({}, catRes2)
  assert.ok(catRes2.data.data.specs.Cement.grades.includes('White Pozzolana'))

  // 6. Admin edits the grade name -> updated name shows in catalog
  const editRes = makeRes()
  await adminUpdateMaterialOption({ params: { id: optId }, body: { name: 'White PPC Plus' }, user: { id: 'admin1' } }, editRes)
  assert.equal(editRes.code, 200)

  const catRes3 = makeRes()
  await getMaterialCatalog({}, catRes3)
  assert.ok(catRes3.data.data.specs.Cement.grades.includes('White PPC Plus'))
  assert.ok(!catRes3.data.data.specs.Cement.grades.includes('White Pozzolana'))

  // 7. Admin adds another grade directly as Approved
  const addRes = makeRes()
  await adminCreateMaterialOption({ body: { name: 'Sulphate Resistant', categoryId: catId, field: 'grade', status: 'Approved' }, user: { id: 'admin1' } }, addRes)
  assert.equal(addRes.code, 201)

  // 8. Admin deletes a grade -> permanently absent from catalog (no hardcoded resurrection)
  const delRes = makeRes()
  await adminDeleteMaterialOption({ params: { id: 'e'.repeat(24) } }, delRes)
  assert.equal(delRes.code, 200)

  const catRes4 = makeRes()
  await getMaterialCatalog({}, catRes4)
  assert.ok(!catRes4.data.data.specs.Cement.grades.includes('OPC 43 Grade'))
  assert.ok(catRes4.data.data.specs.Cement.grades.includes('White PPC Plus'))
})
