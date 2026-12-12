-- Decisão #47 (proposta visual, parte C): coordenadas do produto no mapa da proposta.
-- Só acrescenta "mapCoords" (texto "lat, lng") à lista de campos públicos do catálogo.
BEGIN;
CREATE OR REPLACE FUNCTION public.public_catalog_variables(v jsonb)
 RETURNS jsonb
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  SELECT coalesce(public.project_catalog_json(v, $shape${
  "storage_id": "string",
  "imageKey": "string",
  "region": "string",
  "difficulty": "string",
  "seasonality": "string",
  "type": "string",
  "accommodation_type": "string",
  "service_type": "string",
  "subcategory": "string",
  "subtitle": "string",
  "subtitle_en": "string",
  "subtitle_es": "string",
  "pricingType": "string",
  "priceRange": "string",
  "public_instagram": "string",
  "public_website": "string",
  "public_bookingUrl": "string",
  "public_phone": "string",
  "distanceKm": "number",
  "distanceCarKm": "number",
  "trailDistanceKm": "number",
  "limitPeople": "number",
  "units": "number",
  "totalCapacity": "number",
  "capacity": "primitive",
  "price": "number",
  "priceOnRequest": "string",
  "mapCoords": "string",
  "audience": "string",
  "showPrice": "boolean",
  "featured": "boolean",
  "levelOverride": "string",
  "profileTags": [
    "string"
  ],
  "groupPrices": [
    {
      "people": "number",
      "price": "number"
    }
  ],
  "requiresGuide": "boolean",
  "requires4x4": "boolean",
  "gallery": [
    "string"
  ],
  "gallery_order": [
    "string"
  ],
  "favorites": [
    "string"
  ],
  "amenities": [
    "string"
  ],
  "duration": "primitive",
  "variations": [
    {
      "id": "string",
      "name": "string",
      "description": "string",
      "unit_price": "number",
      "is_active": "boolean",
      "media": [
        "string"
      ]
    }
  ],
  "room_modalities": [
    {
      "type": "string",
      "capacity": "number",
      "sale_price": "number",
      "pricing_type": "string",
      "units": "number",
      "unit_label": "string",
      "total_units": "number",
      "max_capacity": "number",
      "modalities": [
        {
          "type": "string",
          "capacity": "number",
          "sale_price": "number",
          "pricing_type": "string",
          "units": "number"
        }
      ]
    }
  ],
  "days": [
    {
      "day": "number",
      "dayNumber": "number",
      "title": "text",
      "description": "text",
      "imageKey": "string",
      "images": [
        "string"
      ],
      "difficulty": "string",
      "entranceFee": "number",
      "trailDistanceKm": "number",
      "attractions": "texts",
      "items": [
        {
          "id": "string",
          "catalog_item_id": "string",
          "product_id": "string",
          "product_name": "text",
          "product_type": "string",
          "category": "string",
          "item_name": "string",
          "variation_id": "string",
          "imageKey": "string",
          "vehicle_type": "string",
          "description": "text",
          "images": [
            "string"
          ],
          "day_number": "number",
          "item_index": "number",
          "qty": "number",
          "product_variables": {
            "storage_id": "string",
            "imageKey": "string",
            "region": "string",
            "difficulty": "string",
            "seasonality": "string",
            "type": "string",
            "accommodation_type": "string",
            "service_type": "string",
            "subcategory": "string",
            "subtitle": "string",
            "subtitle_en": "string",
            "subtitle_es": "string",
            "pricingType": "string",
            "priceRange": "string",
            "public_instagram": "string",
            "public_website": "string",
            "public_bookingUrl": "string",
            "public_phone": "string",
            "distanceKm": "number",
            "distanceCarKm": "number",
            "trailDistanceKm": "number",
            "limitPeople": "number",
            "units": "number",
            "totalCapacity": "number",
            "capacity": "primitive",
            "price": "number",
            "requiresGuide": "boolean",
            "requires4x4": "boolean",
            "gallery": [
              "string"
            ],
            "gallery_order": [
              "string"
            ],
            "favorites": [
              "string"
            ],
            "amenities": [
              "string"
            ],
            "duration": "primitive",
            "variations": [
              {
                "id": "string",
                "name": "string",
                "description": "string",
                "unit_price": "number",
                "is_active": "boolean",
                "media": [
                  "string"
                ]
              }
            ],
            "room_modalities": [
              {
                "type": "string",
                "capacity": "number",
                "sale_price": "number",
                "pricing_type": "string",
                "units": "number",
                "unit_label": "string",
                "total_units": "number",
                "max_capacity": "number",
                "modalities": [
                  {
                    "type": "string",
                    "capacity": "number",
                    "sale_price": "number",
                    "pricing_type": "string",
                    "units": "number"
                  }
                ]
              }
            ],
            "public_email": "string",
            "longDescription_pt": "string",
            "longDescription_en": "string",
            "longDescription_es": "string",
            "total_capacity": "number",
            "total_rooms": "number"
          },
          "product_description": "text",
          "product_storage_info": {
            "prefix": "string",
            "folder": "string"
          }
        }
      ]
    }
  ],
  "inclusions": "texts",
  "pricing": {
    "atmos4x4": {
      "individual": "number",
      "dupla": "number",
      "trio": "number"
    },
    "carroProprio": {
      "individual": "number",
      "dupla": "number",
      "trio": "number"
    }
  },
  "extraCosts": {
    "entranceFees": "number",
    "equipmentFees": "number",
    "equipmentItems": "texts"
  },
  "public_email": "string",
  "longDescription_pt": "string",
  "longDescription_en": "string",
  "longDescription_es": "string",
  "total_capacity": "number",
  "total_rooms": "number"
}$shape$::jsonb), '{}'::jsonb);
$function$;
COMMIT;
