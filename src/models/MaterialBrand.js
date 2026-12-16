import mongoose from 'mongoose'
const schema = new mongoose.Schema({
  name:{type:String,required:true,maxlength:60},
  categoryId:{type:mongoose.Schema.Types.ObjectId,ref:'Category'},
  category:{type:String,default:'RMC Concrete'},
  field:{type:String,enum:['grade','unit','brand','size'],default:'brand'},
  key:{type:String,unique:true,required:true},
  requestedBy:{type:String,required:true},
  status:{type:String,enum:['Pending','Approved','Rejected'],default:'Pending'},
  reviewedBy:mongoose.Schema.Types.ObjectId
},{timestamps:true})
export const MaterialBrand=mongoose.model('MaterialBrand',schema)
