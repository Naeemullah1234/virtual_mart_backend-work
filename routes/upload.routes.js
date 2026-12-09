const express = require("express");
const router = express.Router();
const { productUpload, reviewUpload } = require("../middleware/imageUpload");
const {protect,authorize,} = require("../middleware/auth.middleware");
const {customerProtect,} = require("../middleware/customerAuth.middleware");
const {deleteUploadedImage,} = require("../controllers/upload.controller");


router.post("/products",protect,authorize("admin"),
  productUpload,
  (req, res) => {
    if (!req.files || req.files.length === 0) {
      return res.status(400).json({
        success: false,
        message: "Please upload at least one image.",
      });
    }

    const images = req.files.map((file) => ({
      filename: file.filename,
      originalName: file.originalname,
     url: file.path,
      size: file.size,
      mimeType: file.mimetype,
      alt: "",
      isPrimary: false,
    }));

    return res.status(200).json({
      success: true,
      message: "Product images uploaded successfully.",
      images,
    });
  }
);


router.post("/reviews",customerProtect,
 reviewUpload,
  (req, res) => {
    if (!req.files || req.files.length === 0) {
      return res.status(400).json({
        success: false,
        message: "Please upload at least one review image.",
      });
    }

    const images = req.files.map((file) => ({
      filename: file.filename,
     url: file.path,
    }));

    return res.status(200).json({
      success: true,
      message: "Review images uploaded successfully.",
      images,
    });
  }
);



router.delete("/products/:filename",protect,authorize("admin"),deleteUploadedImage);

module.exports = router;
