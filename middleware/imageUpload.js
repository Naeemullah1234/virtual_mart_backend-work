
const multer = require("multer");
const crypto = require("crypto");
const cloudinary = require("../config/cloudinary");
const {
  MAX_FILE_SIZE,
  MAX_PRODUCT_IMAGES,
  MAX_REVIEW_IMAGES,
} = require("../config/upload.config");

const allowedTypes = ["image/jpeg", "image/png", "image/webp"];

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_FILE_SIZE,
    files: MAX_PRODUCT_IMAGES,
  },
}).array("images");

const uploadToCloudinary = (file, folder) => {
  return new Promise((resolve, reject) => {
    const publicId = crypto.randomUUID();

    const stream = cloudinary.uploader.upload_stream(
      {
        folder,
        public_id: publicId,
        resource_type: "image",
        allowed_formats: ["jpg", "jpeg", "png", "webp"],
      },
      (error, result) => {
        if (error) return reject(error);
        resolve(result);
      }
    );

    stream.end(file.buffer);
  });
};

const createImageUpload = (folder, maxFiles) => {
  return (req, res, next) => {
    const uploadFiles = multer({
      storage: multer.memoryStorage(),
      limits: {
        fileSize: MAX_FILE_SIZE,
        files: maxFiles,
      },
    }).array("images", maxFiles);

    uploadFiles(req, res, async (error) => {
      if (error) {
        return res.status(400).json({
          success: false,
          message:
            error.code === "LIMIT_FILE_SIZE"
              ? "Each image must not exceed 15 MB."
              : error.code === "LIMIT_FILE_COUNT"
              ? `Maximum ${maxFiles} images are allowed.`
              : error.message,
        });
      }

      const uploadedImages = [];

      try {
        const { fileTypeFromBuffer } = await import("file-type");

        for (const file of req.files || []) {
          const detectedType = await fileTypeFromBuffer(file.buffer);

          if (
            !detectedType ||
            !allowedTypes.includes(detectedType.mime) ||
            file.mimetype !== detectedType.mime
          ) {
            throw new Error(
              "Invalid image file. Only genuine JPG, PNG and WEBP images are allowed."
            );
          }
        }

        for (const file of req.files || []) {
          const result = await uploadToCloudinary(file, folder);

          uploadedImages.push({
            ...file,
            filename: result.public_id,
            public_id: result.public_id,
            path: result.secure_url,
          });

          delete uploadedImages[uploadedImages.length - 1].buffer;
        }

        req.files = uploadedImages;
        next();
      } catch (err) {
        await Promise.allSettled(
          uploadedImages.map((file) =>
            cloudinary.uploader.destroy(file.public_id)
          )
        );

        return res.status(400).json({
          success: false,
          message: err.message || "Image upload failed.",
        });
      }
    });
  };
};

const productUpload = createImageUpload(
  "virtual-mart/products",
  MAX_PRODUCT_IMAGES
);

const reviewUpload = createImageUpload(
  "virtual-mart/reviews",
  MAX_REVIEW_IMAGES
);

const productVariantUpload = createImageUpload(
  "virtual-mart/product-variants",
  1
);

module.exports = {
  productUpload,
  reviewUpload,
  productVariantUpload,
};
