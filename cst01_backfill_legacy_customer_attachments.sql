-- One-time backfill: move legacy base64 attachments out of customer JSON and into bytea archive.
-- Idempotent: rows already converted to fileId/fileUrl are skipped.
DO $$
DECLARE
  r record;
  a jsonb;
  mime text;
  bytes bytea;
  doc_id bigint;
  file_name_value text;
  file_url_value text;
BEGIN
  FOR r IN
    SELECT c.company_id,c.customer_id,c.created_by_user_id,c.created_by,e.key AS doc_key,e.value AS doc_item
    FROM public.customers c
    CROSS JOIN LATERAL jsonb_each(COALESCE(c.kyc_documents,'{}'::jsonb)) e
    WHERE e.key IN ('pan','gstin','tan','cin_llpin','address_proof','udyam','iec','epfo','esic','master_agreement')
      AND e.value->'attachment' ? 'dataUrl'
      AND COALESCE(e.value->'attachment'->>'fileId','')=''
  LOOP
    a := r.doc_item->'attachment';
    mime := lower(COALESCE(a->>'type',substring(a->>'dataUrl' from '^data:([^;]+);base64,')));
    IF mime NOT IN ('application/pdf','image/jpeg','image/jpg','image/png','image/webp') THEN CONTINUE; END IF;
    bytes := decode(split_part(a->>'dataUrl',',',2),'base64');
    IF octet_length(bytes)=0 OR octet_length(bytes)>5242880 THEN CONTINUE; END IF;
    file_name_value := COALESCE(NULLIF(a->>'name',''),upper(replace(r.doc_key,'_',' '))||'.bin');
    INSERT INTO public.cst_customer_documents
      (company_id,customer_id,tab_key,document_key,document_name,document_number,applicable,file_name,mime_type,file_size,file_content,file_url,uploaded_by,uploaded_by_name)
    VALUES
      (r.company_id,r.customer_id,'tab4',upper(r.doc_key),upper(replace(r.doc_key,'_',' ')),r.doc_item->>'docNumber',true,file_name_value,mime,octet_length(bytes),bytes,'/api/cst/customers/'||r.customer_id||'/documents/__ID__/content',r.created_by_user_id,'LEGACY IMPORT')
    RETURNING document_id INTO doc_id;
    file_url_value := '/api/cst/customers/'||r.customer_id||'/documents/'||doc_id||'/content';
    UPDATE public.cst_customer_documents SET file_url=file_url_value WHERE document_id=doc_id;
    UPDATE public.customers
      SET kyc_documents=jsonb_set(kyc_documents,ARRAY[r.doc_key,'attachment'],
        jsonb_build_object('name',file_name_value,'type',mime,'size',octet_length(bytes),'fileId',doc_id,'fileUrl',file_url_value),true)
      WHERE company_id=r.company_id AND customer_id=r.customer_id;
  END LOOP;

  FOR r IN
    SELECT c.company_id,c.customer_id,c.created_by_user_id,c.bank_details->'cancelledCheque' AS attachment,c.bank_details->>'accountNumber' AS account_number
    FROM public.customers c
    WHERE c.bank_details->'cancelledCheque' ? 'dataUrl'
      AND COALESCE(c.bank_details->'cancelledCheque'->>'fileId','')=''
  LOOP
    a := r.attachment;
    mime := lower(COALESCE(a->>'type',substring(a->>'dataUrl' from '^data:([^;]+);base64,')));
    IF mime NOT IN ('application/pdf','image/jpeg','image/jpg','image/png','image/webp') THEN CONTINUE; END IF;
    bytes := decode(split_part(a->>'dataUrl',',',2),'base64');
    IF octet_length(bytes)=0 OR octet_length(bytes)>5242880 THEN CONTINUE; END IF;
    file_name_value := COALESCE(NULLIF(a->>'name',''),'CANCELLED-CHEQUE.pdf');
    INSERT INTO public.cst_customer_documents
      (company_id,customer_id,tab_key,document_key,document_name,document_type,document_number,applicable,file_name,mime_type,file_size,file_content,file_url,uploaded_by,uploaded_by_name)
    VALUES
      (r.company_id,r.customer_id,'tab4','BANK_CANCELLED_CHEQUE','Cancelled Cheque','BANK',r.account_number,true,file_name_value,mime,octet_length(bytes),bytes,'/api/cst/customers/'||r.customer_id||'/documents/__ID__/content',r.created_by_user_id,'LEGACY IMPORT')
    RETURNING document_id INTO doc_id;
    file_url_value := '/api/cst/customers/'||r.customer_id||'/documents/'||doc_id||'/content';
    UPDATE public.cst_customer_documents SET file_url=file_url_value WHERE document_id=doc_id;
    UPDATE public.customers
      SET bank_details=jsonb_set(bank_details,ARRAY['cancelledCheque'],
        jsonb_build_object('name',file_name_value,'type',mime,'size',octet_length(bytes),'fileId',doc_id,'fileUrl',file_url_value),true)
      WHERE company_id=r.company_id AND customer_id=r.customer_id;
  END LOOP;

  FOR r IN
    SELECT q.company_id,q.customer_id,q.request_id,q.document_name,q.document_type,q.attachment,c.created_by_user_id
    FROM public.cst_customer_document_requests q
    JOIN public.customers c ON c.company_id=q.company_id AND c.customer_id=q.customer_id
    WHERE q.attachment ? 'dataUrl' AND q.uploaded_document_id IS NULL
  LOOP
    a := r.attachment;
    mime := lower(COALESCE(a->>'type',substring(a->>'dataUrl' from '^data:([^;]+);base64,')));
    IF mime NOT IN ('application/pdf','image/jpeg','image/jpg','image/png','image/webp') THEN CONTINUE; END IF;
    bytes := decode(split_part(a->>'dataUrl',',',2),'base64');
    IF octet_length(bytes)=0 OR octet_length(bytes)>5242880 THEN CONTINUE; END IF;
    file_name_value := COALESCE(NULLIF(a->>'name',''),r.document_name||'.pdf');
    INSERT INTO public.cst_customer_documents
      (company_id,customer_id,tab_key,document_key,document_name,document_type,file_name,mime_type,file_size,file_content,file_url,uploaded_by,uploaded_by_name,request_id)
    VALUES
      (r.company_id,r.customer_id,'tab4','CUSTOM_REQUEST_'||r.request_id,r.document_name,r.document_type,file_name_value,mime,octet_length(bytes),bytes,'/api/cst/customers/'||r.customer_id||'/documents/__ID__/content',r.created_by_user_id,'LEGACY IMPORT',r.request_id)
    RETURNING document_id INTO doc_id;
    file_url_value := '/api/cst/customers/'||r.customer_id||'/documents/'||doc_id||'/content';
    UPDATE public.cst_customer_documents SET file_url=file_url_value WHERE document_id=doc_id;
    UPDATE public.cst_customer_document_requests
      SET attachment=jsonb_build_object('name',file_name_value,'type',mime,'size',octet_length(bytes),'fileId',doc_id,'fileUrl',file_url_value),uploaded_document_id=doc_id
      WHERE request_id=r.request_id;
  END LOOP;

  FOR r IN
    SELECT d.company_id,d.customer_id,d.decision_id,d.override_attachment,d.approved_by,d.approved_by_name
    FROM public.cst_customer_verification_decisions d
    WHERE d.override_attachment ? 'dataUrl'
  LOOP
    a := r.override_attachment;
    mime := lower(COALESCE(a->>'type',substring(a->>'dataUrl' from '^data:([^;]+);base64,')));
    IF mime NOT IN ('application/pdf','image/jpeg','image/jpg','image/png','image/webp') THEN CONTINUE; END IF;
    bytes := decode(split_part(a->>'dataUrl',',',2),'base64');
    IF octet_length(bytes)=0 OR octet_length(bytes)>5242880 THEN CONTINUE; END IF;
    file_name_value := COALESCE(NULLIF(a->>'name',''),'MANAGEMENT-DECLARATION.pdf');
    INSERT INTO public.cst_customer_documents
      (company_id,customer_id,tab_key,document_key,document_name,document_type,file_name,mime_type,file_size,file_content,file_url,uploaded_by,uploaded_by_name)
    VALUES
      (r.company_id,r.customer_id,'tab4','MANAGEMENT_OVERRIDE','Management Signed Declaration','MANAGEMENT',file_name_value,mime,octet_length(bytes),bytes,'/api/cst/customers/'||r.customer_id||'/documents/__ID__/content',r.approved_by,COALESCE(r.approved_by_name,'LEGACY IMPORT'))
    RETURNING document_id INTO doc_id;
    file_url_value := '/api/cst/customers/'||r.customer_id||'/documents/'||doc_id||'/content';
    UPDATE public.cst_customer_documents SET file_url=file_url_value WHERE document_id=doc_id;
    UPDATE public.cst_customer_verification_decisions
      SET override_attachment=jsonb_build_object('name',file_name_value,'type',mime,'size',octet_length(bytes),'fileId',doc_id,'fileUrl',file_url_value)
      WHERE decision_id=r.decision_id;
  END LOOP;
END $$;
