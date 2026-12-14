"use strict";
const {checkPermission,getFieldPermissions,filterReadableFields,validateWritableFields}=require('./security-engine');
const CUSTOMER='MST_CUSTOMER', ENQUIRY='OPS_ENQUIRY';
const enquiryFields={customerName:'customer_name',customerId:'customer_id',contactPerson:'contact_person',mobile:'mobile',designation:'designation',email:'email',fromPin:'from_pincode',fromCity:'from_city',fromState:'from_state',fromLandmark:'from_landmark',toPin:'to_pincode',toCity:'to_city',toState:'to_state',toLandmark:'to_landmark',materialNature:'material_nature',packagingType:'packaging_type',cargoHeight:'cargo_height',cargoWidth:'cargo_width',cargoLength:'cargo_length',weightTon:'weight_ton',truckType:'truck_type',noOfTrucks:'no_of_trucks',expectedLoadingDate:'expected_loading_date',expectedRate:'expected_rate',loadType:'load_type',leadSource:'lead_source'};
const customerFromEnquiry={customerName:'customer_name',contactPerson:'contact_person',mobile:'mobile',designation:'designation',email:'email',customerPin:'pincode',customerCity:'city',customerState:'state',companyType:'business_constitution',companyEmail:'company_email',companyPhone:'company_phone',companyAddress:'company_address'};
function denied(message='ACCESS DENIED'){throw Object.assign(new Error(message),{statusCode:403});}
async function authorize(db,user,cid,resource,action){
 if(!await checkPermission(db,user.user_id,cid,resource,action))denied(`${resource}: ${action} NOT PERMITTED`);
 return getFieldPermissions(db,user.user_id,cid,resource);
}
// Reject writes to prohibited fields, including empty values, rather than silently overwriting data.
function validateMapped(input,fields,permissions,ignore=[]){
 const mapped={};for(const [key,value] of Object.entries(input)){if(ignore.includes(key))continue;if(!Object.hasOwn(fields,key))denied('UNKNOWN FIELD: '+key);mapped[fields[key]]=value;}
 validateWritableFields(mapped,permissions);
}
function maskProfile(profile,permissions){
 if(!profile)return profile;
 const out={customer:filterReadableFields(profile.customer,permissions,['customer_id'])};
 for(const group of ['contacts','addresses','gstRegistrations']){
  const allowed=Object.fromEntries(Object.entries(permissions).filter(([k,p])=>k.startsWith(group+'.')&&p.can_view).map(([k,p])=>[k.slice(group.length+1),p]));
  out[group]=Object.keys(allowed).length?(profile[group]||[]).map(r=>filterReadableFields(r,allowed)):[];
 }
 // Existing completeness calculations can reveal restricted values indirectly.
 const allowedIdentity=['customer_name','trade_name','customer_group','business_constitution','nature_of_business','pan','cin_llpin','udyam_number'];
 out.completeness=allowedIdentity.every(k=>permissions[k]?.can_view)?profile.completeness:{scope:'RESTRICTED',total:0,completed:0,percentage:null,pending:[]};
 return out;
}
module.exports={CUSTOMER,ENQUIRY,enquiryFields,customerFromEnquiry,authorize,validateMapped,maskProfile,filterReadableFields,validateWritableFields,denied};
